#!/usr/bin/env node
import fs from 'node:fs';

const args = process.argv.slice(2);

function resolveModelArg(argv) {
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === '--model' || argv[i] === '-m') {
      return argv[i + 1];
    }
  }
  return null;
}

const modelArg = resolveModelArg(args);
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

if (args[0] === 'models') {
  process.stdout.write('fake-a\tFake A\nfake-b\tFake B\n');
  process.exit(0);
}

if (args[0] === '--version') {
  process.stdout.write('fake-tool 1.0.0\n');
  process.exit(0);
}

if (process.env.FAKE_LOG_FILE && modelArg) {
  fs.appendFileSync(
    process.env.FAKE_LOG_FILE,
    JSON.stringify({ model: modelArg, mode, ts: Date.now() }) + '\n',
    'utf8',
  );
}

function runMode() {
  switch (mode) {
    case 'ok':
      process.stdout.write('OK\n');
      process.exit(0);
      break;

    case 'quota':
      process.stderr.write('Error 429 RESOURCE_EXHAUSTED\n');
      process.exit(1);
      break;

    case 'billing':
      process.stderr.write('Credit balance is too low\n');
      process.exit(1);
      break;

    case 'login':
      process.stderr.write('401 not logged in\n');
      process.exit(1);
      break;

    case 'noaccess':
      process.stderr.write('403 PERMISSION_DENIED model not available for your plan\n');
      process.exit(1);
      break;

    case 'crash':
      process.stdout.write('something odd\n');
      process.exit(3);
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
          clearInterval(timer);
          process.exit(0);
        }
      }, 1000);
      break;
    }

    default:
      process.stderr.write(`Unknown FAKE_MODE: ${mode}\n`);
      process.exit(1);
  }
}

const delayMs = Number.parseInt(process.env.FAKE_DELAY_MS || '0', 10);
if (Number.isFinite(delayMs) && delayMs > 0 && mode !== 'hang' && mode !== 'slow') {
  setTimeout(runMode, delayMs);
} else {
  runMode();
}
