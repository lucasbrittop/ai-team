#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import { classifyOutput } from './lib/classify.mjs';
import { extractSessionIdFromLog } from './lib/session.mjs';
import { killProcessTree } from './lib/spawn.mjs';

const EXIT_CODES = {
  FINISHED: 0,
  ERROR: 1,
  STALLED: 2,
  QUOTA: 3,
  NO_ACCESS: 4,
  BILLING: 9,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number' || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function readLogStat(logPath) {
  try {
    const st = fs.statSync(logPath);
    return { size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { size: -1, mtimeMs: -1 };
  }
}

function readLogText(logPath) {
  try {
    return fs.readFileSync(logPath, 'utf8');
  } catch {
    return '';
  }
}

function readExitCode(exitCodePath) {
  try {
    if (!fs.existsSync(exitCodePath)) return null;
    const raw = fs.readFileSync(exitCodePath, 'utf8').trim();
    if (!/^-?\d+$/.test(raw)) return null;
    return Number.parseInt(raw, 10);
  } catch {
    return null;
  }
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[name] = next;
        i += 1;
      } else {
        flags[name] = true;
      }
    }
  }
  return flags;
}

async function waitForPidDeath(pid, maxWaitMs = 3000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return;
    await sleep(100);
  }
}

function mapClassificationToStatus(kind) {
  switch (kind) {
    case 'ok':
      return 'FINISHED';
    case 'quota':
      return 'QUOTA';
    case 'no_access':
      return 'NO_ACCESS';
    case 'billing':
      return 'BILLING';
    case 'needs_login':
    case 'error':
    default:
      return 'ERROR';
  }
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const jobDir = flags.job;

  if (!jobDir) {
    process.stderr.write(
      'Usage: watch.mjs --job <dir> [--stall-min 15] [--busy-file <path>] [--poll-sec 60]\n',
    );
    process.exit(1);
  }

  const stallValue = flags['stall-min'] !== undefined ? Number(flags['stall-min']) : 15;
  const pollSec = flags['poll-sec'] !== undefined ? Number(flags['poll-sec']) : 60;
  const busyFile = typeof flags['busy-file'] === 'string' ? flags['busy-file'] : null;

  if (!Number.isFinite(stallValue) || stallValue <= 0) {
    process.stderr.write(`Invalid --stall-min value: ${flags['stall-min']}\n`);
    process.exit(1);
  }
  if (!Number.isFinite(pollSec) || pollSec <= 0) {
    process.stderr.write(`Invalid --poll-sec value: ${flags['poll-sec']}\n`);
    process.exit(1);
  }

  const unitMs = process.env.PO_AI_TEAM_STALL_UNIT === 'sec' ? 1000 : 60_000;
  const stallMs = stallValue * unitMs;
  const pollMs = pollSec * 1000;

  const metaPath = path.join(jobDir, 'meta.json');
  const logPath = path.join(jobDir, 'log.txt');
  const exitCodePath = path.join(jobDir, 'exit-code');
  const resultPath = path.join(jobDir, 'result.json');

  if (!fs.existsSync(metaPath)) {
    process.stderr.write(`meta.json not found in ${jobDir}\n`);
    process.exit(1);
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const pid = meta.pid;

  let lastStat = readLogStat(logPath);
  let lastActivityAt = Date.now();
  let stalled = false;

  while (true) {
    if (!isPidAlive(pid)) {
      break;
    }

    const now = Date.now();
    const curStat = readLogStat(logPath);
    if (curStat.size !== lastStat.size || curStat.mtimeMs !== lastStat.mtimeMs) {
      lastStat = curStat;
      lastActivityAt = now;
    }

    const isBusy = busyFile ? fs.existsSync(busyFile) : false;
    if (isBusy) {
      lastActivityAt = now;
    } else if (now - lastActivityAt >= stallMs) {
      stalled = true;
      killProcessTree(pid);
      await waitForPidDeath(pid);
      break;
    }

    await sleep(pollMs);
  }

  const logText = readLogText(logPath);
  const tail800 = logText.slice(-800);
  const classifyTail = logText.slice(-2000);
  const exitCode = readExitCode(exitCodePath);

  // Re-read meta.json in case the detached runner recorded session_id on exit.
  let latestMeta = meta;
  try {
    latestMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch {
    latestMeta = meta;
  }
  let sessionId =
    typeof latestMeta?.session_id === 'string' && latestMeta.session_id.trim()
      ? latestMeta.session_id.trim()
      : null;
  if (!sessionId) {
    const extracted = extractSessionIdFromLog(logText);
    if (extracted) {
      sessionId = extracted;
      try {
        const updatedMeta = { ...latestMeta, session_id: sessionId };
        fs.writeFileSync(metaPath, JSON.stringify(updatedMeta, null, 2) + '\n', 'utf8');
      } catch {
        // ignore meta write error
      }
    }
  }

  let status;
  if (stalled) {
    status = 'STALLED';
  } else if (exitCode === 0) {
    status = 'FINISHED';
  } else {
    let tool = null;
    try {
      const { tools } = loadCatalog();
      tool = tools.find((t) => t.id === meta.tool) || null;
    } catch {
      tool = null;
    }
    const effectiveExitCode = exitCode !== null ? exitCode : 0;
    const kind = classifyOutput(tool, classifyTail, effectiveExitCode);
    status = mapClassificationToStatus(kind);
  }

  const result = {
    status,
    exit_code: exitCode,
    tool: meta.tool,
    model: meta.model,
    pid: meta.pid,
    started: meta.started,
    finished: new Date().toISOString(),
    session_id: sessionId,
    log_tail: tail800,
  };
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n', 'utf8');

  process.stdout.write(status + '\n');
  if (tail800.length > 0) {
    process.stdout.write(tail800);
    if (!tail800.endsWith('\n')) {
      process.stdout.write('\n');
    }
  }

  process.exit(EXIT_CODES[status] ?? 1);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((err) => {
    process.stderr.write((err?.message || String(err)) + '\n');
    process.exit(1);
  });
}
