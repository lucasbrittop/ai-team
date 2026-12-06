#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);

function resolveFlagArg(argv, names) {
  for (let i = 0; i < argv.length - 1; i++) {
    if (names.includes(argv[i])) {
      return argv[i + 1];
    }
  }
  return null;
}

const modelArg = resolveFlagArg(args, ['--model', '-m']);
const conversationArg = resolveFlagArg(args, ['--conversation', '--resume', '--session']);
const outputFormatArg = resolveFlagArg(args, ['--output-format', '--format']);
const isJsonOutput = outputFormatArg === 'json' || args.includes('--json');

let mode = process.env.FAKE_MODE || 'ok';
if (process.env.FAKE_MODE_MAP) {
  try {
    const map = JSON.parse(process.env.FAKE_MODE_MAP);
    if (modelArg && Object.prototype.hasOwnProperty.call(map, modelArg)) {
      mode = map[modelArg];
    }
  } catch {
    // ignore malformed map
  }
}

if (mode === 'echoargs') {
  process.stdout.write(JSON.stringify(args) + '\n');
  process.exit(0);
}

if (args[0] === 'conversations' && args[1] === 'clean') {
  const ids = args.slice(2).filter((a) => !a.startsWith('-'));
  if (process.env.FAKE_DELETE_LOG) {
    fs.appendFileSync(
      process.env.FAKE_DELETE_LOG,
      JSON.stringify({ args, ids, ts: Date.now() }) + '\n',
      'utf8',
    );
  }
  if (process.env.FAKE_DELETE_FAIL === '1') {
    process.stderr.write('delete failed\n');
    process.exit(1);
  }
  process.stdout.write(`deleted ${ids.join(',')}\n`);
  process.exit(0);
}

if (args[0] === 'conversations' && args[1] === 'list') {
  process.stdout.write('conv-fake-001\n');
  process.exit(0);
}

if (args[0] === 'models') {
  process.stdout.write('fake-a\tFake A\nfake-b\tFake B\n');
  process.exit(0);
}

if (args[0] === '--version') {
  process.stdout.write('fake-tool 1.0.0\n');
  process.exit(0);
}

if (process.env.FAKE_ARGS_LOG) {
  fs.appendFileSync(process.env.FAKE_ARGS_LOG, JSON.stringify(args) + '\n', 'utf8');
}

if (process.env.FAKE_LOG_FILE && modelArg) {
  fs.appendFileSync(
    process.env.FAKE_LOG_FILE,
    JSON.stringify({ model: modelArg, mode, conversation: conversationArg, ts: Date.now() }) + '\n',
    'utf8',
  );
}

const sessionId = conversationArg || process.env.FAKE_SESSION_ID || 'fake-conv-default';
const startTs = Date.now();

function exitWithCode(code) {
  if (process.env.FAKE_TIMING_LOG && modelArg) {
    fs.appendFileSync(
      process.env.FAKE_TIMING_LOG,
      JSON.stringify({ model: modelArg, pid: process.pid, start: startTs, end: Date.now() }) + '\n',
      'utf8',
    );
  }
  process.exit(code);
}

function runMode() {
  switch (mode) {
    case 'ok':
      if (isJsonOutput) {
        process.stdout.write(
          JSON.stringify({
            conversation_id: sessionId,
            resumed: Boolean(conversationArg),
            result: 'OK',
          }) + '\n',
        );
      } else {
        process.stdout.write('OK\n');
      }
      exitWithCode(0);
      break;

    case 'quota':
      process.stderr.write('Error 429 RESOURCE_EXHAUSTED\n');
      exitWithCode(1);
      break;

    case 'billing':
      process.stderr.write('Credit balance is too low\n');
      exitWithCode(1);
      break;

    case 'login':
      process.stderr.write('401 not logged in\n');
      exitWithCode(1);
      break;

    case 'noaccess':
      process.stderr.write('403 PERMISSION_DENIED model not available for your plan\n');
      exitWithCode(1);
      break;

    case 'crash':
      process.stdout.write('something odd\n');
      exitWithCode(3);
      break;

    case 'hang':
      setInterval(() => {}, 60_000);
      break;

    case 'slow': {
      const totalSeconds = Math.max(1, Number.parseInt(process.env.FAKE_SECONDS || '3', 10));
      let elapsed = 0;
      const timer = setInterval(() => {
        elapsed += 1;
        process.stdout.write(`tick ${elapsed}/${totalSeconds}\n`);
        if (elapsed >= totalSeconds) {
          if (isJsonOutput) {
            process.stdout.write(
              JSON.stringify({ conversation_id: sessionId, result: 'done' }) + '\n',
            );
          }
          clearInterval(timer);
          exitWithCode(0);
        }
      }, 1000);
      break;
    }

    default:
      process.stderr.write(`Unknown FAKE_MODE: ${mode}\n`);
      exitWithCode(1);
  }
}

const delayMs = Number.parseInt(process.env.FAKE_DELAY_MS || '0', 10);
const barrierDir = process.env.FAKE_BARRIER_DIR;

function startRun() {
  if (Number.isFinite(delayMs) && delayMs > 0 && mode !== 'hang' && mode !== 'slow') {
    setTimeout(runMode, delayMs);
  } else {
    runMode();
  }
}

if (barrierDir && modelArg) {
  fs.mkdirSync(barrierDir, { recursive: true });
  const marker = path.join(barrierDir, `${process.pid}-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(marker, '', 'utf8');
  const targetCount = Math.max(1, Number.parseInt(process.env.FAKE_BARRIER_COUNT || '2', 10));
  const barrierTimeoutMs = Math.max(100, Number.parseInt(process.env.FAKE_BARRIER_TIMEOUT_MS || '5000', 10));
  const deadline = Date.now() + barrierTimeoutMs;
  const waitBarrier = () => {
    try {
      if (fs.readdirSync(barrierDir).length >= targetCount || Date.now() >= deadline) {
        startRun();
        return;
      }
    } catch {
      startRun();
      return;
    }
    setTimeout(waitBarrier, 25);
  };
  waitBarrier();
} else {
  startRun();
}
