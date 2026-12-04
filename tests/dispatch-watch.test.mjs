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

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function makeSandbox({ fakeConsent = true, nosafeConsent = false } = {}) {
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
    const pid = Number.parseInt(dRes.output.trim(), 10);
    assert.ok(pid > 0, `expected positive pid, got ${dRes.output}`);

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

test('watch detects STALLED (exit 2) on hanging job and kills its pid', async () => {
  const sb = makeSandbox();
  try {
    const dRes = await spawnTool(
      process.execPath,
      [dispatchCli, '--tool', 'fake', '--model', 'fake-a', '--brief', sb.briefPath, '--job', sb.jobDir],
      { env: sb.env({ FAKE_MODE: 'hang' }) },
    );
    assert.equal(dRes.code, 0, dRes.output);
    const pid = Number.parseInt(dRes.output.trim(), 10);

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
    const pid = Number.parseInt(dRes.output.trim(), 10);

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
