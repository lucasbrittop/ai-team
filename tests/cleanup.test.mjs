import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnTool } from '../skills/po-ai-team/scripts/lib/spawn.mjs';
import { extractSessionIdFromLog } from '../skills/po-ai-team/scripts/lib/session.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureCatalog = path.join(__dirname, 'fixtures', 'catalog');
const fakeBin =
  process.platform === 'win32'
    ? path.join(__dirname, 'fixtures', 'fake-tool.cmd')
    : path.join(__dirname, 'fixtures', 'fake-tool.mjs');

const cleanupCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'cleanup.mjs');

function makeSandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-cleanup-'));
  const homeDir = path.join(root, 'home');
  const repoDir = path.join(root, 'repo');
  const jobsRoot = path.join(repoDir, '.po-ai-team', 'jobs');
  const deleteLog = path.join(root, 'delete-calls.jsonl');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(jobsRoot, { recursive: true });

  const team = {
    version: 1,
    updated: '2026-12-06T12:00:00Z',
    po: { tool: 'claude' },
    allow_po_model_autonomous: false,
    cleanup: 'ask',
    tools: {
      fake: {
        path: fakeBin,
        version: '1.0.0',
        plan: 'test',
        autonomous_consent: true,
      },
      'fake-nosafe': {
        path: fakeBin,
        version: '1.0.0',
        plan: 'test',
        autonomous_consent: true,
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
        checked: '2026-12-06',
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
        checked: '2026-12-06',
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
    FAKE_DELETE_LOG: deleteLog,
    ...extra,
  });

  const writeJob = (baseDir, name, { meta, result }) => {
    const dir = path.join(baseDir, name);
    fs.mkdirSync(dir, { recursive: true });
    if (meta) fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    if (result) fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 2), 'utf8');
    return dir;
  };

  const readDeleteCalls = () => {
    if (!fs.existsSync(deleteLog)) return [];
    return fs
      .readFileSync(deleteLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  };

  const destroy = () => {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };

  return { root, homeDir, repoDir, jobsRoot, deleteLog, env, writeJob, readDeleteCalls, destroy };
}

test('extractSessionIdFromLog handles agy, claude, codex, grok, opencode, and prefixed logs', () => {
  assert.equal(
    extractSessionIdFromLog('{"conversation_id":"agy-123","result":"ok"}\n'),
    'agy-123',
  );
  assert.equal(
    extractSessionIdFromLog('{"type":"result","session_id":"claude-456"}\n'),
    'claude-456',
  );
  assert.equal(
    extractSessionIdFromLog(
      '{"type":"thread.started","thread_id":"codex-789"}\n{"type":"turn.completed"}\n',
    ),
    'codex-789',
  );
  assert.equal(
    extractSessionIdFromLog('progress line\n{"sessionId":"grok-abc","ok":true}\n'),
    'grok-abc',
  );
  assert.equal(
    extractSessionIdFromLog('{"type":"step","sessionID":"ses_opencode_1"}\n'),
    'ses_opencode_1',
  );
  assert.equal(extractSessionIdFromLog('plain text without json'), null);
});

test('cleanup.mjs --list lists recorded sessions from --cwd and --jobs-root with deletion support', async () => {
  const sb = makeSandbox();
  try {
    sb.writeJob(sb.jobsRoot, 'job-01', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T10:00:00Z',
        session_id: 'conv-01',
      },
    });
    sb.writeJob(sb.jobsRoot, 'job-02', {
      meta: {
        tool: 'fake-nosafe',
        model: 'nosafe-a',
        started: '2026-12-06T11:00:00Z',
        session_id: 'conv-manual-02',
      },
    });
    // Job without session_id should not appear in --list
    sb.writeJob(sb.jobsRoot, 'job-03-nosid', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T11:30:00Z',
        session_id: null,
      },
    });

    const listRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--list', '--cwd', sb.repoDir, '--json'],
      { env: sb.env() },
    );
    assert.equal(listRes.code, 0, listRes.output);
    const items = JSON.parse(listRes.output);
    assert.equal(items.length, 2);
    const j1 = items.find((i) => i.job === 'job-01');
    const j2 = items.find((i) => i.job === 'job-02');
    assert.equal(j1.session_id, 'conv-01');
    assert.equal(j1.tool, 'fake');
    assert.equal(j1.finished, '2026-12-06T10:00:00Z');
    assert.equal(j1.supports_delete, true);
    assert.equal(j2.session_id, 'conv-manual-02');
    assert.equal(j2.tool, 'fake-nosafe');
    assert.equal(j2.supports_delete, false);

    // Human-readable output also works and includes tool, job, session_id, deletion support
    const humanRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--list', '--cwd', sb.repoDir],
      { env: sb.env() },
    );
    assert.equal(humanRes.code, 0, humanRes.output);
    assert.match(humanRes.output, /job-01/);
    assert.match(humanRes.output, /conv-01/);
    assert.match(humanRes.output, /manual/);

    // Custom --jobs-root
    const customRoot = path.join(sb.root, 'custom-jobs');
    sb.writeJob(customRoot, 'custom-1', {
      result: { tool: 'fake', model: 'fake-a', status: 'FINISHED', session_id: 'conv-custom' },
    });
    const customRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--list', '--jobs-root', customRoot, '--json'],
      { env: sb.env() },
    );
    assert.equal(customRes.code, 0, customRes.output);
    const customItems = JSON.parse(customRes.output);
    assert.equal(customItems.length, 1);
    assert.equal(customItems[0].session_id, 'conv-custom');
  } finally {
    sb.destroy();
  }
});

test('cleanup.mjs --delete deletes ONLY recorded ids, marks result.json, reports manual, never touches unrecorded ids', async () => {
  const sb = makeSandbox();
  try {
    const j1 = sb.writeJob(sb.jobsRoot, 'job-01', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T10:00:00Z',
        session_id: 'conv-recorded-1',
      },
    });
    // Resumed fix-up job sharing the same session_id
    const j1Fix = sb.writeJob(sb.jobsRoot, 'job-01-fix', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T10:30:00Z',
        session_id: 'conv-recorded-1',
      },
    });
    // Tool without delete_args -> manual
    const jManual = sb.writeJob(sb.jobsRoot, 'job-02-manual', {
      result: {
        tool: 'fake-nosafe',
        model: 'nosafe-a',
        status: 'FINISHED',
        finished: '2026-12-06T11:00:00Z',
        session_id: 'conv-manual-2',
      },
    });
    // Another job NOT passed to --delete (and an external unrecorded conversation 'conv-external-user')
    const jOther = sb.writeJob(sb.jobsRoot, 'job-03-untouched', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T12:00:00Z',
        session_id: 'conv-not-targeted',
      },
    });

    const delRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--delete', j1, j1Fix, jManual, '--json'],
      { env: sb.env() },
    );
    assert.equal(delRes.code, 0, delRes.output);
    const out = JSON.parse(delRes.output);
    assert.equal(out.length, 3);
    assert.equal(out[0].action, 'deleted');
    assert.equal(out[1].action, 'deleted');
    assert.equal(out[2].action, 'manual');

    // Fake CLI delete was called ONCE with ONLY conv-recorded-1 (never conv-manual-2, conv-not-targeted, or any external id)
    const calls = sb.readDeleteCalls();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].ids, ['conv-recorded-1']);
    assert.ok(calls[0].args.includes('--yes'));

    // Both job-01 and job-01-fix have result.json.session_deleted = true
    assert.equal(JSON.parse(fs.readFileSync(path.join(j1, 'result.json'), 'utf8')).session_deleted, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(j1Fix, 'result.json'), 'utf8')).session_deleted, true);
    // Manual tool is NOT marked session_deleted
    assert.notEqual(
      JSON.parse(fs.readFileSync(path.join(jManual, 'result.json'), 'utf8')).session_deleted,
      true,
    );
    // Untouched job is NOT marked session_deleted
    assert.notEqual(
      JSON.parse(fs.readFileSync(path.join(jOther, 'result.json'), 'utf8')).session_deleted,
      true,
    );

    // Re-running --delete on j1 does not call delete CLI again
    const delAgain = await spawnTool(
      process.execPath,
      [cleanupCli, '--delete', j1, '--json'],
      { env: sb.env() },
    );
    assert.equal(delAgain.code, 0, delAgain.output);
    assert.equal(JSON.parse(delAgain.output)[0].action, 'already_deleted');
    assert.equal(sb.readDeleteCalls().length, 1);
  } finally {
    sb.destroy();
  }
});

test('cleanup.mjs --all-finished only deletes finished recorded jobs and --jobs requires --yes', async () => {
  const sb = makeSandbox();
  try {
    const jFin = sb.writeJob(sb.jobsRoot, 'job-fin', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'FINISHED',
        finished: '2026-12-06T10:00:00Z',
        session_id: 'conv-fin-1',
      },
    });
    const jRunning = sb.writeJob(sb.jobsRoot, 'job-running', {
      meta: {
        tool: 'fake',
        model: 'fake-a',
        started: '2026-12-06T11:00:00Z',
        session_id: 'conv-running-2',
      },
    });
    const jErr = sb.writeJob(sb.jobsRoot, 'job-err', {
      result: {
        tool: 'fake',
        model: 'fake-a',
        status: 'ERROR',
        finished: '2026-12-06T11:30:00Z',
        session_id: 'conv-err-3',
      },
    });

    // --jobs without --yes is refused and deletes nothing
    const refuseRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--all-finished', '--cwd', sb.repoDir, '--jobs'],
      { env: sb.env() },
    );
    assert.equal(refuseRes.code, 1);
    assert.match(refuseRes.output, /--yes/);
    assert.equal(sb.readDeleteCalls().length, 0);
    assert.ok(fs.existsSync(jFin));

    // --all-finished --jobs --yes deletes ONLY conv-fin-1 and removes ONLY job-fin folder
    const okRes = await spawnTool(
      process.execPath,
      [cleanupCli, '--all-finished', '--cwd', sb.repoDir, '--jobs', '--yes', '--json'],
      { env: sb.env() },
    );
    assert.equal(okRes.code, 0, okRes.output);
    const out = JSON.parse(okRes.output);
    assert.equal(out.length, 1);
    assert.equal(out[0].job, 'job-fin');
    assert.equal(out[0].action, 'deleted');
    assert.equal(out[0].folder_removed, true);

    const calls = sb.readDeleteCalls();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].ids, ['conv-fin-1']);
    assert.equal(fs.existsSync(jFin), false, 'job-fin folder should be removed');
    assert.equal(fs.existsSync(jRunning), true, 'unfinished job folder must remain');
    assert.equal(fs.existsSync(jErr), true, 'errored job folder must remain');
  } finally {
    sb.destroy();
  }
});
