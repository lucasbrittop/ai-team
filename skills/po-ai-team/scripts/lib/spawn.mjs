import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function isWinCmd(exe) {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(String(exe));
}

function quoteCmdArg(arg) {
  const s = String(arg);
  const escaped = s
    .replace(/(\\*)"/g, '$1$1""')
    .replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

function buildSpawnSpec(exe, args) {
  if (isWinCmd(exe)) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const inner = [quoteCmdArg(exe), ...args.map(quoteCmdArg)].join(' ');
    return {
      command: comspec,
      spawnArgs: ['/d', '/s', '/c', `"${inner}"`],
      extraOpts: { windowsVerbatimArguments: true },
    };
  }
  return {
    command: exe,
    spawnArgs: args.map(String),
    extraOpts: {},
  };
}

export function killProcessTree(pid) {
  if (!pid || typeof pid !== 'number') return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/T', '/F', '/PID', String(pid)], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.unref();
    } catch {
      // ignore if process already exited
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // ignore if process already exited
    }
  }
}

export function spawnTool(exe, args = [], opts = {}) {
  const { cwd, timeoutMs, detached, logFile, env } = opts;
  const { command, spawnArgs, extraOpts } = buildSpawnSpec(exe, args);

  let logStream = null;
  if (logFile) {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    logStream = fs.createWriteStream(logFile, { flags: 'w' });
  }

  return new Promise((resolve) => {
    const child = spawn(command, spawnArgs, {
      cwd,
      env: env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: detached ?? process.platform !== 'win32',
      ...extraOpts,
    });

    const chunks = [];
    let timedOut = false;
    let settled = false;
    let timer = null;
    let killFallbackTimer = null;

    const finish = (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (killFallbackTimer) clearTimeout(killFallbackTimer);
      if (logStream) logStream.end();
      resolve({
        code: typeof code === 'number' ? code : null,
        output: Buffer.concat(chunks).toString('utf8'),
        timedOut,
      });
    };

    const onChunk = (buf) => {
      chunks.push(buf);
      if (logStream) logStream.write(buf);
    };

    child.stdout?.on('data', onChunk);
    child.stderr?.on('data', onChunk);

    child.on('error', (err) => {
      const msg = Buffer.from(String(err?.message ?? err) + '\n', 'utf8');
      onChunk(msg);
      finish(null);
    });

    child.on('close', (code) => {
      finish(code);
    });

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child.pid);
        killFallbackTimer = setTimeout(() => finish(null), 2000);
        killFallbackTimer.unref();
      }, timeoutMs);
      timer.unref();
    }
  });
}

export function spawnToolDetached(exe, args = [], opts = {}) {
  const { cwd, logFile, env } = opts;
  const { command, spawnArgs, extraOpts } = buildSpawnSpec(exe, args);

  let fd = null;
  let stdio = 'ignore';
  if (logFile) {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fd = fs.openSync(logFile, 'w');
    stdio = ['ignore', fd, fd];
  }

  try {
    let launchCmd = command;
    let launchArgs = spawnArgs;
    let launchExtra = extraOpts;

    // On Windows, spawning cmd.exe directly with detached:true drops stdout/stderr
    // from console children (like node.exe inside npm .cmd shims). Relay through a
    // detached node process that pipes cmd.exe's output to the inherited log fd.
    if (isWinCmd(exe) && logFile) {
      const relayScript =
        "const {spawn}=require('node:child_process');" +
        'const spec=JSON.parse(process.argv[1]);' +
        "const c=spawn(spec.command,spec.args,{stdio:['ignore','pipe','pipe'],windowsVerbatimArguments:true,windowsHide:true});" +
        'c.stdout.pipe(process.stdout);' +
        'c.stderr.pipe(process.stderr);' +
        "c.on('error',(e)=>{process.stderr.write(String(e)+'\\n');process.exit(1);});" +
        "c.on('close',(code)=>process.exit(code??1));";
      launchCmd = process.execPath;
      launchArgs = ['-e', relayScript, JSON.stringify({ command, args: spawnArgs })];
      launchExtra = {};
    }

    const child = spawn(launchCmd, launchArgs, {
      cwd,
      env: env ?? process.env,
      stdio,
      detached: true,
      windowsHide: true,
      ...launchExtra,
    });
    child.unref();
    return { pid: child.pid };
  } finally {
    if (fd !== null) {
      fs.closeSync(fd);
    }
  }
}
