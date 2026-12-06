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
  const { cwd, logFile, exitCodeFile, metaFile, metaBase, captureSessionId = false, env } = opts;
  const { command, spawnArgs, extraOpts } = buildSpawnSpec(exe, args);
  const resolvedExitCodeFile = exitCodeFile ? path.resolve(exitCodeFile) : null;
  const resolvedMetaFile = metaFile ? path.resolve(metaFile) : null;

  let fd = null;
  let stdio = 'ignore';
  if (logFile) {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fd = fs.openSync(logFile, 'w');
    stdio = ['ignore', fd, fd];
  }
  if (resolvedExitCodeFile) {
    fs.mkdirSync(path.dirname(resolvedExitCodeFile), { recursive: true });
  }

  try {
    let launchCmd = command;
    let launchArgs = spawnArgs;
    let launchExtra = extraOpts;

    // Relay through a detached node process when recording exitCodeFile,
    // capturing session_id into meta.json, or spawning a Windows .cmd/.bat shim
    // with a logFile (direct detached cmd.exe drops stdout/stderr from console children).
    if (resolvedExitCodeFile || captureSessionId || (isWinCmd(exe) && logFile)) {
      const relayScript =
        "const fs=require('node:fs');" +
        "const path=require('node:path');" +
        "const {spawn}=require('node:child_process');" +
        'const spec=JSON.parse(process.argv[1]);' +
        "const spawnOpts={stdio:(spec.hasLog||spec.captureSessionId)?['ignore','pipe','pipe']:'ignore',windowsHide:true};" +
        'if(spec.windowsVerbatimArguments)spawnOpts.windowsVerbatimArguments=true;' +
        "const fields=['conversation_id','session_id','sessionId','sessionID','thread_id'];" +
        "const valid=(v)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=256&&!/[\\s\\r\\n]/.test(v.trim())&&!v.trim().startsWith('-');" +
        'const pick=(o)=>{if(!o||typeof o!=="object"||Array.isArray(o))return null;for(const f of fields){if(valid(o[f]))return o[f].trim();}if(o.session&&typeof o.session==="object"&&valid(o.session.id))return o.session.id.trim();if(o.data&&typeof o.data==="object"){for(const f of fields){if(valid(o.data[f]))return o.data[f].trim();}}return null;};' +
        'const extract=(txt)=>{const raw=String(txt||"").trim();if(!raw)return null;if(raw.startsWith("{")&&raw.endsWith("}")){try{const id=pick(JSON.parse(raw));if(id)return id;}catch{}}const lines=raw.split(/\\r?\\n/);for(let i=lines.length-1;i>=0;i--){const l=lines[i].trim();if(!l.startsWith("{")||!l.endsWith("}"))continue;try{const id=pick(JSON.parse(l));if(id)return id;}catch{}}const last=raw.lastIndexOf("}");if(last>0){let idx=raw.indexOf("{");while(idx!==-1&&idx<last){try{const id=pick(JSON.parse(raw.slice(idx,last+1)));if(id)return id;}catch{}idx=raw.indexOf("{",idx+1);}}return null;};' +
        'const updateMeta=(sid)=>{if(!sid||!spec.metaFile)return;try{let m=null;if(fs.existsSync(spec.metaFile)){try{m=JSON.parse(fs.readFileSync(spec.metaFile,"utf8"));}catch{m=null;}}if(!m||typeof m!=="object"){m={...(spec.metaBase||{}),pid:process.pid};}if(!m.session_id){m.session_id=sid;const tmp=spec.metaFile+".tmp."+process.pid;fs.writeFileSync(tmp,JSON.stringify(m,null,2)+"\\n","utf8");fs.renameSync(tmp,spec.metaFile);}}catch{}};' +
        "const writeCode=(code)=>{if(!spec.exitCodeFile)return;try{fs.mkdirSync(path.dirname(spec.exitCodeFile),{recursive:true});fs.writeFileSync(spec.exitCodeFile,String(code)+'\\n','utf8');}catch{}};" +
        'const c=spawn(spec.command,spec.args,spawnOpts);' +
        'let captured="";const MAX_CAP=262144;' +
        'if(c.stdout){c.stdout.on("data",(buf)=>{if(spec.hasLog)process.stdout.write(buf);if(spec.captureSessionId){captured+=buf.toString("utf8");if(captured.length>MAX_CAP)captured=captured.slice(-MAX_CAP);}});}' +
        'if(c.stderr){c.stderr.on("data",(buf)=>{if(spec.hasLog)process.stderr.write(buf);});}' +
        "c.on('error',(e)=>{if(spec.hasLog)process.stderr.write(String(e)+'\\n');writeCode(1);process.exit(1);});" +
        "c.on('close',(code)=>{const finalCode=typeof code==='number'?code:1;if(spec.captureSessionId){const sid=extract(captured);if(sid)updateMeta(sid);}writeCode(finalCode);process.exit(finalCode);});";
      launchCmd = process.execPath;
      launchArgs = [
        '-e',
        relayScript,
        JSON.stringify({
          command,
          args: spawnArgs,
          windowsVerbatimArguments: Boolean(extraOpts.windowsVerbatimArguments),
          hasLog: Boolean(logFile),
          exitCodeFile: resolvedExitCodeFile,
          metaFile: resolvedMetaFile,
          metaBase: metaBase || null,
          captureSessionId: Boolean(captureSessionId),
        }),
      ];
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
