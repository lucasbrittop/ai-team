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

  const cleanup = () => {
    try {
      const metaPath = path.join(jobDir, 'meta.json');
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta?.pid && isPidAlive(meta.pid)) {
          killProcessTree(meta.pid);
        }
      }
    } catch {
      // ignore
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };

  return { root, homeDir, jobDir, briefPath, env, cleanup };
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
    const parsed = parseDispatchOutput(dRes.output);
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
    sb.cleanup();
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
    sbQuota.cleanup();
  }

  const sbNoAccess = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sbNoAccess.briefPath, '--job', sbNoAccess.jobDir],
      { env: sbNoAccess.env({ FAKE_MODE: 'noaccess' }) },
    );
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
    sbNoAccess.cleanup();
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
    sb.cleanup();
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
    const { pid } = parseDispatchOutput(dRes.output);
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
    sb.cleanup();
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
    const { pid } = parseDispatchOutput(dRes.output);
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
    sb.cleanup();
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
    sb.cleanup();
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
    assert.equal(dRes.code, 0, dRes.output);
    const meta = JSON.parse(fs.readFileSync(path.join(sb.jobDir, 'meta.json'), 'utf8'));
    assert.equal(meta.mode, 'safe');
    assert.match(meta.prompt, /Continue from the current working tree; do not start over\./);
  } finally {
    sb.cleanup();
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
    sb.cleanup();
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
    sb.cleanup();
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
    assert.equal(avail.code, 0, avail.output);

    // 6. expired quota model still dispatches
    const expiredJob = path.join(sb.root, 'job-expired');
    const expired = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-quota-expired-high', '--brief', sb.briefPath, '--job', expiredJob],
      { env: sb.env({ FAKE_MODE: 'ok' }) },
    );
    assert.equal(expired.code, 0, expired.output);
  } finally {
    sb.cleanup();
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
    const p1 = parseDispatchOutput(d1.output);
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
    const p2 = parseDispatchOutput(d2.output);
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
    sb.cleanup();
  }
});
