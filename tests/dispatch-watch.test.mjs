import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnTool, killProcessTree } from '../skills/po-ai-team/scripts/lib/spawn.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureCatalog = path.join(__dirname, 'fixtures', 'catalog');
const fakeBin =
  process.platform === 'win32'
    ? path.join(__dirname, 'fixtures', 'fake-tool.cmd')
    : path.join(__dirname, 'fixtures', 'fake-tool.mjs');

const dispatchCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'dispatch.mjs');
const watchCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'watch.mjs');

function parseDispatchOutput(output) {
  const lines = String(output ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const pidLine = lines.find((l) => /^pid=\d+$/.test(l));
  const jobLine = lines.find((l) => l.startsWith('job='));
  const logLine = lines.find((l) => l.startsWith('log='));
  return {
    pid: pidLine ? Number.parseInt(pidLine.slice(4), 10) : Number.NaN,
    job: jobLine ? jobLine.slice(4) : null,
    log: logLine ? logLine.slice(4) : null,
    lines,
  };
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

async function waitForPidExit(pid, timeoutMs = 15_000) {
  if (!pid || typeof pid !== 'number' || pid <= 0) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return !isPidAlive(pid);
}

function collectMetaPids(dir) {
  const pids = new Set();
  const walk = (cur) => {
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name === 'meta.json') {
        try {
          const meta = JSON.parse(fs.readFileSync(full, 'utf8'));
          if (typeof meta?.pid === 'number' && Number.isInteger(meta.pid) && meta.pid > 0) {
            pids.add(meta.pid);
          }
        } catch {
          // ignore
        }
      }
    }
  };
  walk(dir);
  return pids;
}

function makeSandbox({ fakeConsent = true, nosafeConsent = false, extraModels = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-dw-'));
  const homeDir = path.join(root, 'home');
  const jobDir = path.join(root, 'job');
  const briefPath = path.join(root, 'brief.md');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.writeFileSync(briefPath, '# Test brief\n', 'utf8');

  const team = {
    version: 1,
    updated: '2026-12-03T12:00:00Z',
    po: { tool: 'claude' },
    allow_po_model_autonomous: false,
    tools: {
      fake: {
        path: fakeBin,
        version: '1.0.0',
        plan: 'test',
        autonomous_consent: fakeConsent,
      },
      'fake-nosafe': {
        path: fakeBin,
        version: '1.0.0',
        plan: 'test',
        autonomous_consent: nosafeConsent,
      },
    },
    models: [
      {
        tool: 'fake',
        id: 'fake-a',
        variant: 'fake-a',
        tier: 'junior',
        status: 'available',
        reason: null,
        checked: '2026-12-03',
        quota_until: null,
        po_quota: false,
      },
      {
        tool: 'fake-nosafe',
        id: 'nosafe-a',
        variant: 'nosafe-a',
        tier: 'mid',
        status: 'available',
        reason: null,
        checked: '2026-12-03',
        quota_until: null,
        po_quota: false,
      },
      ...extraModels,
    ],
  };

  fs.writeFileSync(path.join(homeDir, 'team.json'), JSON.stringify(team, null, 2), 'utf8');

  const env = (extra = {}) => ({
    ...process.env,
    PO_AI_TEAM_HOME: homeDir,
    PO_AI_TEAM_CATALOG: fixtureCatalog,
    PO_AI_TEAM_STALL_UNIT: 'sec',
    ...extra,
  });

  const trackedPids = new Set();
  const trackPid = (pid) => {
    if (typeof pid === 'number' && Number.isInteger(pid) && pid > 0) {
      trackedPids.add(pid);
    }
  };
  const trackOutput = (output) => {
    const parsed = parseDispatchOutput(output);
    trackPid(parsed.pid);
    return parsed;
  };

  const cleanup = async () => {
    const pids = new Set([...trackedPids, ...collectMetaPids(root)]);
    await Promise.all(
      [...pids].map(async (pid) => {
        const exited = await waitForPidExit(pid, 15_000);
        if (!exited) {
          killProcessTree(pid);
          await waitForPidExit(pid, 5_000);
        }
      }),
    );
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };

  return { root, homeDir, jobDir, briefPath, env, trackPid, trackOutput, cleanup };
}

test('dispatch + watch completes slow job with FINISHED and exit 0', async () => {
  const sb = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'slow', FAKE_SECONDS: '3' }) },
    );
    assert.equal(dRes.code, 0, dRes.output);
    const parsed = sb.trackOutput(dRes.output);
    const pid = parsed.pid;
    assert.ok(pid > 0, `expected positive pid, got ${dRes.output}`);
    assert.equal(parsed.job, path.resolve(sb.jobDir));
    assert.equal(parsed.log, path.resolve(sb.jobDir, 'log.txt'));

    const meta = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'meta.json'), 'utf8'));
    assert.equal(meta.tool, 'fake');
    assert.equal(meta.model, 'fake-a');
    assert.equal(meta.pid, pid);
    assert.equal(meta.mode, 'autonomous');

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '10', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(wRes.code, 0, wRes.output);
    const firstLine = wRes.output.split(/\r?\n/)[0].trim();
    assert.equal(firstLine, 'FINISHED');
    assert.match(wRes.output, /tick 3\/3/);

    const result = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'FINISHED');
    assert.equal(result.exit_code, 0);
    assert.equal(fs.readFileSync(path.join(sb.jobDir, 'exit-code'), 'utf8').trim(), '0');
  } finally {
    await sb.cleanup();
  }
});

test('watch reports QUOTA (exit 3) and NO_ACCESS (exit 4)', async () => {
  const sbQuota = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sbQuota.briefPath, '--job', sbQuota.jobDir],
      { env: sbQuota.env({ FAKE_MODE: 'quota' }) },
    );
    sbQuota.trackOutput(dRes.output);
    assert.equal(dRes.code, 0, dRes.output);

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sbQuota.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sbQuota.env() },
    );
    assert.equal(wRes.code, 3, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'QUOTA');
    const result = JSON.parse(fs.readFileSync(path.join(sbQuota.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'QUOTA');
  } finally {
    await sbQuota.cleanup();
  }

  const sbNoAccess = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sbNoAccess.briefPath, '--job', sbNoAccess.jobDir],
      { env: sbNoAccess.env({ FAKE_MODE: 'noaccess' }) },
    );
    sbNoAccess.trackOutput(dRes.output);
    assert.equal(dRes.code, 0, dRes.output);

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sbNoAccess.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sbNoAccess.env() },
    );
    assert.equal(wRes.code, 4, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'NO_ACCESS');
    const result = JSON.parse(fs.readFileSync(path.join(sbNoAccess.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'NO_ACCESS');
  } finally {
    await sbNoAccess.cleanup();
  }
});

test('watch reports BILLING (exit 9) on billing errors', async () => {
  const sb = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'billing' }) },
    );
    sb.trackOutput(dRes.output);
    assert.equal(dRes.code, 0, dRes.output);

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(wRes.code, 9, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'BILLING');
    const result = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'BILLING');
  } finally {
    await sb.cleanup();
  }
});

test('watch detects STALLED (exit 2) on hanging job and kills its pid', async () => {
  const sb = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'hang' }) },
    );
    assert.equal(dRes.code, 0, dRes.output);
    const { pid } = sb.trackOutput(dRes.output);
    assert.ok(pid > 0, `expected positive pid, got ${dRes.output}`);

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '3', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(wRes.code, 2, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'STALLED');
    assert.equal(isPidAlive(pid), false, `expected pid ${pid} to be killed`);

    const result = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'STALLED');
  } finally {
    await sb.cleanup();
  }
});

test('watch respects --busy-file and only stalls after busy-file is removed', async () => {
  const sb = makeSandbox();
  const busyFile = path.join(sb.root, 'busy.lock');
  fs.writeFileSync(busyFile, 'building', 'utf8');
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'hang' }) },
    );
    assert.equal(dRes.code, 0, dRes.output);
    const { pid } = sb.trackOutput(dRes.output);
    assert.ok(pid > 0, `expected positive pid, got ${dRes.output}`);

    const start = Date.now();
    const removeTimer = setTimeout(() => {
      try {
        fs.unlinkSync(busyFile);
      } catch {
        // ignore
      }
    }, 5000);

    let wRes;
    try {
      wRes = await spawnTool(
        process.execPath,
        [watchCli, '--job', sb.jobDir, '--stall-min', '3', '--busy-file', busyFile, '--poll-sec', '1'],
        { env: sb.env(), timeoutMs: 20_000 },
      );
    } finally {
      clearTimeout(removeTimer);
    }

    const elapsed = Date.now() - start;
    assert.equal(wRes.timedOut, false);
    assert.equal(wRes.code, 2, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'STALLED');
    assert.ok(elapsed >= 4800, `stalled too early while busy-file existed (${elapsed}ms)`);
    assert.equal(isPidAlive(pid), false, `expected pid ${pid} to be killed`);
  } finally {
    await sb.cleanup();
  }
});

test('dispatch exits 7 when tool has no autonomous consent and safe is null', async () => {
  const sb = makeSandbox({ nosafeConsent: false });
  try {
    const dRes = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake-nosafe',
        '--model',
        'nosafe-a',
        '--brief',
        sb.briefPath,
        '--job',
        sb.jobDir,
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(dRes.code, 7, dRes.output);
    assert.match(dRes.output, /tool not usable without autonomous consent/i);
  } finally {
    await sb.cleanup();
  }
});

test('dispatch with --continue records continuation instruction in meta.json prompt', async () => {
  const sb = makeSandbox({ fakeConsent: false });
  try {
    const dRes = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake',
        '--model',
        'fake-a',
        '--brief',
        sb.briefPath,
        '--job',
        sb.jobDir,
        '--continue',
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    sb.trackOutput(dRes.output);
    assert.equal(dRes.code, 0, dRes.output);
    const meta = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'meta.json'), 'utf8'));
    assert.equal(meta.mode, 'safe');
    assert.match(meta.prompt, /Continue from the current working tree; do not start over\./);
  } finally {
    await sb.cleanup();
  }
});

test('watch reports ERROR (exit 1) and records exit_code on non-zero crash without known patterns', async () => {
  const sb = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'crash' }) },
    );
    sb.trackOutput(dRes.output);
    assert.equal(dRes.code, 0, dRes.output);

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(wRes.code, 1, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'ERROR');
    assert.match(wRes.output, /something odd/);

    assert.equal(fs.readFileSync(path.join(sb.jobDir, 'exit-code'), 'utf8').trim(), '3');
    const result = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'ERROR');
    assert.equal(result.exit_code, 3);
  } finally {
    await sb.cleanup();
  }
});

test('watch falls back to log-only classification when exit-code file is missing (old jobs)', async () => {
  const sb = makeSandbox();
  try {
    fs.mkdirSync(sb.jobDir, { recursive: true });
    fs.writeFileSync(
      path.join(sb.jobDir, 'meta.json'),
      JSON.stringify({
        tool: 'fake',
        model: 'fake-a',
        pid: 99999999,
        started: '2026-12-03T12:00:00Z',
        brief: sb.briefPath,
        mode: 'autonomous',
      }),
      'utf8',
    );
    fs.writeFileSync(path.join(sb.jobDir, 'log.txt'), 'all good\n', 'utf8');

    const wRes = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(wRes.code, 0, wRes.output);
    assert.equal(wRes.output.split(/\r?\n/)[0].trim(), 'FINISHED');

    const result = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'result.json'), 'utf8'));
    assert.equal(result.status, 'FINISHED');
    assert.equal(result.exit_code, null);
  } finally {
    await sb.cleanup();
  }
});

test('dispatch exits 8 when model is unavailable, in active quota, or absent from team.json', async () => {
  const sb = makeSandbox({
    extraModels: [
      {
        tool: 'fake',
        id: 'fake-unavail',
        variant: 'fake-unavail-high',
        tier: 'principal',
        status: 'unavailable',
        reason: 'not in my plan',
        checked: '2026-12-03',
        quota_until: null,
        po_quota: false,
      },
      {
        tool: 'fake',
        id: 'fake-quota-future',
        variant: 'fake-quota-future-high',
        tier: 'mid',
        status: 'quota',
        reason: '429',
        checked: '2026-12-03',
        quota_until: '2099-01-01T00:00:00Z',
        po_quota: false,
      },
      {
        tool: 'fake',
        id: 'fake-quota-expired',
        variant: 'fake-quota-expired-high',
        tier: 'mid',
        status: 'quota',
        reason: '429',
        checked: '2026-12-03',
        quota_until: '2020-01-01T00:00:00Z',
        po_quota: false,
      },
    ],
  });
  try {
    // 1. unavailable matched by variant
    const unavailByVariant = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-unavail-high', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(unavailByVariant.code, 8, unavailByVariant.output);
    assert.match(
      unavailByVariant.output,
      /model not available in team\.json \(status: unavailable\); pick with team\.mjs next/,
    );
    assert.equal(fs.existsSync(path.join(sb.jobDir, 'meta.json')), false);

    // 2. unavailable matched by family id
    const unavailById = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-unavail', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(unavailById.code, 8, unavailById.output);
    assert.match(
      unavailById.output,
      /model not available in team\.json \(status: unavailable\); pick with team\.mjs next/,
    );

    // 3. quota with quota_until in the future
    const quotaFuture = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-quota-future-high', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(quotaFuture.code, 8, quotaFuture.output);
    assert.match(
      quotaFuture.output,
      /model not available in team\.json \(status: quota\); pick with team\.mjs next/,
    );

    // 4. absent from team.json
    const absent = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-missing', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(absent.code, 8, absent.output);
    assert.match(absent.output, /not in team\.json/);

    // 5. available model still dispatches
    const availJob = path.join(sb.root, 'job-avail');
    const avail = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', availJob],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    sb.trackOutput(avail.output);
    assert.equal(avail.code, 0, avail.output);

    // 6. expired quota model still dispatches
    const expiredJob = path.join(sb.root, 'job-expired');
    const expired = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-quota-expired-high', '--brief', sb.briefPath, '--job', expiredJob],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    sb.trackOutput(expired.output);
    assert.equal(expired.code, 0, expired.output);
  } finally {
    await sb.cleanup();
  }
});

test('second dispatch in same job dir archives previous attempt to attempt-1 and keeps new prompt', async () => {
  const sb = makeSandbox();
  const brief2 = path.join(sb.root, 'brief-2.md');
  fs.writeFileSync(brief2, '# Second brief\n', 'utf8');
  try {
    const d1 = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(d1.code, 0, d1.output);
    const p1 = sb.trackOutput(d1.output);
    assert.ok(p1.pid > 0, d1.output);
    assert.equal(p1.job, path.resolve(sb.jobDir));
    assert.equal(p1.log, path.resolve(sb.jobDir, 'log.txt'));

    const w1 = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w1.code, 0, w1.output);

    const d2 = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', brief2, '--job', sb.jobDir, '--continue'],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(d2.code, 0, d2.output);
    assert.match(d2.output, /archived previous attempt to attempt-1/);
    const p2 = sb.trackOutput(d2.output);
    assert.ok(p2.pid > 0, d2.output);
    assert.equal(p2.job, path.resolve(sb.jobDir));
    assert.equal(p2.log, path.resolve(sb.jobDir, 'log.txt'));

    const attempt1Dir = path.join(sb.jobDir, 'attempt-1');
    assert.ok(fs.existsSync(path.join(attempt1Dir, 'meta.json')));
    assert.ok(fs.existsSync(path.join(attempt1Dir, 'result.json')));
    assert.ok(fs.existsSync(path.join(attempt1Dir, 'exit-code')));
    assert.ok(fs.existsSync(path.join(attempt1Dir, 'log.txt')));

    const oldMeta = JSON.parse(fs.readFileSync(path.join(attempt1Dir, 'meta.json'), 'utf8'));
    assert.equal(oldMeta.brief, sb.briefPath);

    const newMeta = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'meta.json'), 'utf8'));
    assert.equal(newMeta.brief, brief2);
    assert.match(newMeta.prompt, /brief-2\.md/);
    assert.match(newMeta.prompt, /Continue from the current working tree/);

    const w2 = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w2.code, 0, w2.output);

    const d3 = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', brief2, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    sb.trackOutput(d3.output);
    assert.equal(d3.code, 0, d3.output);
    assert.match(d3.output, /archived previous attempt to attempt-2/);
    assert.ok(fs.existsSync(path.join(sb.jobDir, 'attempt-2', 'meta.json')));

    const w3 = await spawnTool(
      process.execPath,
      [watchCli, '--job', sb.jobDir, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w3.code, 0, w3.output);
  } finally {
    await sb.cleanup();
  }
});

test('watch: exit code 0 wins regardless of log text; narrowed patterns apply on non-zero exit', async () => {
  const sb = makeSandbox();
  try {
    const makeFinishedJob = (name, logContent, exitCodeVal) => {
      const dir = path.join(sb.root, name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'meta.json'),
        JSON.stringify({
          tool: 'fake',
          model: 'fake-a',
          pid: 99999999,
          started: '2026-12-06T12:00:00Z',
          brief: sb.briefPath,
          mode: 'autonomous',
        }),
        'utf8',
      );
      fs.writeFileSync(path.join(dir, 'log.txt'), logContent, 'utf8');
      if (exitCodeVal !== null) {
        fs.writeFileSync(path.join(dir, 'exit-code'), `${exitCodeVal}\n`, 'utf8');
      }
      return dir;
    };

    // 1. Plain words "implemented quota and billing handling" + exit 0 -> FINISHED (exit 0)
    const dir1 = makeFinishedJob('job-prose-ok', 'implemented quota and billing handling\n', 0);
    const w1 = await spawnTool(
      process.execPath,
      [watchCli, '--job', dir1, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w1.code, 0, w1.output);
    assert.equal(w1.output.split(/\r?\n/)[0].trim(), 'FINISHED');

    // 2. Even real error strings + exit 0 -> FINISHED (exit code 0 wins)
    const dir2 = makeFinishedJob('job-429-ok', 'Tested Error 429 RESOURCE_EXHAUSTED handling\n', 0);
    const w2 = await spawnTool(
      process.execPath,
      [watchCli, '--job', dir2, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w2.code, 0, w2.output);
    assert.equal(w2.output.split(/\r?\n/)[0].trim(), 'FINISHED');

    // 3. Same plain words + exit 1 -> ERROR (exit 1), NOT QUOTA or BILLING
    const dir3 = makeFinishedJob('job-prose-err', 'implemented quota and billing handling\n', 1);
    const w3 = await spawnTool(
      process.execPath,
      [watchCli, '--job', dir3, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w3.code, 1, w3.output);
    assert.equal(w3.output.split(/\r?\n/)[0].trim(), 'ERROR');

    // 4. Error 429 RESOURCE_EXHAUSTED + exit 1 -> QUOTA (exit 3)
    const dir4 = makeFinishedJob('job-429-err', 'Error 429 RESOURCE_EXHAUSTED\n', 1);
    const w4 = await spawnTool(
      process.execPath,
      [watchCli, '--job', dir4, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w4.code, 3, w4.output);
    assert.equal(w4.output.split(/\r?\n/)[0].trim(), 'QUOTA');
  } finally {
    await sb.cleanup();
  }
});

test('dispatch + watch capture session_id in meta.json and result.json and support --resume-from', async () => {
  const sb = makeSandbox();
  const job1 = path.join(sb.root, 'job-1');
  const job2 = path.join(sb.root, 'job-2');
  const brief2 = path.join(sb.root, 'brief-fix.md');
  const argsLog = path.join(sb.root, 'fake-args.jsonl');
  fs.writeFileSync(brief2, '# Fix-up brief\n', 'utf8');
  try {
    // 1. First dispatch with fake tool in JSON mode captures fake conversation_id
    const d1 = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', job1],
      { env: sb.env({ FAKE_MODE: 'ok', FAKE_SESSION_ID: 'conv-fake-001', FAKE_ARGS_LOG: argsLog }) },
    );
    sb.trackOutput(d1.output);
    assert.equal(d1.code, 0, d1.output);

    const w1 = await spawnTool(
      process.execPath,
      [watchCli, '--job', job1, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w1.code, 0, w1.output);

    const meta1 = JSON.parse(fs.readFileSync(path.join(job1, 'meta.json'), 'utf8'));
    const res1 = JSON.parse(fs.readFileSync(path.join(job1, 'result.json'), 'utf8'));
    assert.equal(meta1.session_id, 'conv-fake-001');
    assert.equal(res1.session_id, 'conv-fake-001');

    // 2. Resume from job-1 with same tool + model launches with --conversation conv-fake-001
    const d2 = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake',
        '--model',
        'fake-a',
        '--brief',
        brief2,
        '--job',
        job2,
        '--resume-from',
        job1,
      ],
      { env: sb.env({ FAKE_MODE: 'ok', FAKE_ARGS_LOG: argsLog }) },
    );
    sb.trackOutput(d2.output);
    assert.equal(d2.code, 0, d2.output);

    const w2 = await spawnTool(
      process.execPath,
      [watchCli, '--job', job2, '--stall-min', '5', '--poll-sec', '1'],
      { env: sb.env() },
    );
    assert.equal(w2.code, 0, w2.output);

    const meta2 = JSON.parse(fs.readFileSync(path.join(job2, 'meta.json'), 'utf8'));
    const res2 = JSON.parse(fs.readFileSync(path.join(job2, 'result.json'), 'utf8'));
    assert.equal(meta2.session_id, 'conv-fake-001');
    assert.equal(meta2.resumed_from, path.resolve(job1));
    assert.equal(res2.session_id, 'conv-fake-001');

    const loggedCalls = fs
      .readFileSync(argsLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    assert.equal(loggedCalls.length, 2);
    assert.ok(loggedCalls[0].includes('--output-format'), `first call missing --output-format: ${loggedCalls[0]}`);
    assert.ok(loggedCalls[0].includes('json'), `first call missing json: ${loggedCalls[0]}`);
    const convIdx = loggedCalls[1].indexOf('--conversation');
    assert.ok(convIdx >= 0, `resume call missing --conversation: ${loggedCalls[1]}`);
    assert.equal(loggedCalls[1][convIdx + 1], 'conv-fake-001');
    assert.ok(
      loggedCalls[1].some((a) => a.includes('brief-fix.md')),
      `resume call missing new brief: ${loggedCalls[1]}`,
    );
  } finally {
    await sb.cleanup();
  }
});

test('dispatch --resume-from exits 11 on tool/model mismatch, missing session_id, or unsupported resume_args', async () => {
  const sb = makeSandbox({
    nosafeConsent: true,
    extraModels: [
      {
        tool: 'fake',
        id: 'fake-b',
        variant: 'fake-b',
        tier: 'mid',
        status: 'available',
        reason: null,
        checked: '2026-12-06',
        quota_until: null,
        po_quota: false,
      },
    ],
  });
  try {
    const prevWithSession = path.join(sb.root, 'prev-ok');
    fs.mkdirSync(prevWithSession, { recursive: true });
    fs.writeFileSync(
      path.join(prevWithSession, 'result.json'),
      JSON.stringify({ tool: 'fake', model: 'fake-a', session_id: 'conv-abc', status: 'FINISHED' }),
      'utf8',
    );

    const prevNoSession = path.join(sb.root, 'prev-nosession');
    fs.mkdirSync(prevNoSession, { recursive: true });
    fs.writeFileSync(
      path.join(prevNoSession, 'result.json'),
      JSON.stringify({ tool: 'fake', model: 'fake-a', session_id: null, status: 'FINISHED' }),
      'utf8',
    );

    const prevNosafe = path.join(sb.root, 'prev-nosafe');
    fs.mkdirSync(prevNosafe, { recursive: true });
    fs.writeFileSync(
      path.join(prevNosafe, 'result.json'),
      JSON.stringify({ tool: 'fake-nosafe', model: 'nosafe-a', session_id: 'conv-ns', status: 'FINISHED' }),
      'utf8',
    );

    // 1. Model differs
    const rModel = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake',
        '--model',
        'fake-b',
        '--brief',
        sb.briefPath,
        '--job',
        path.join(sb.root, 'j-model'),
        '--resume-from',
        prevWithSession,
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(rModel.code, 11, rModel.output);
    assert.match(rModel.output, /model/i);

    // 2. Tool differs
    const rTool = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake-nosafe',
        '--model',
        'nosafe-a',
        '--brief',
        sb.briefPath,
        '--job',
        path.join(sb.root, 'j-tool'),
        '--resume-from',
        prevWithSession,
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(rTool.code, 11, rTool.output);
    assert.match(rTool.output, /tool/i);

    // 3. No session_id recorded
    const rNoSid = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake',
        '--model',
        'fake-a',
        '--brief',
        sb.briefPath,
        '--job',
        path.join(sb.root, 'j-nosid'),
        '--resume-from',
        prevNoSession,
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(rNoSid.code, 11, rNoSid.output);
    assert.match(rNoSid.output, /session_id/i);

    // 4. Tool has no resume_args
    const rNoResume = await spawnTool(
      process.execPath,
      [
        dispatchCli,
        '--tool',
        'fake-nosafe',
        '--model',
        'nosafe-a',
        '--brief',
        sb.briefPath,
        '--job',
        path.join(sb.root, 'j-noresume'),
        '--resume-from',
        prevNosafe,
      ],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(rNoResume.code, 11, rNoResume.output);
    assert.match(rNoResume.output, /resume_args/i);
  } finally {
    await sb.cleanup();
  }
});
