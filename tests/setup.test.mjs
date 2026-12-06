import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnTool } from '../skills/po-ai-team/scripts/lib/spawn.mjs';
import { validateTeam } from '../skills/po-ai-team/scripts/lib/team.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureCatalog = path.join(__dirname, 'fixtures', 'catalog');
const fakeBin =
  process.platform === 'win32'
    ? path.join(__dirname, 'fixtures', 'fake-tool.cmd')
    : path.join(__dirname, 'fixtures', 'fake-tool.mjs');
const setupCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'setup.mjs');

function makeTempDir(prefix = 'po-ai-team-setup-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function baseEnv(extra = {}) {
  const env = { ...process.env };
  if ('PATH' in extra) {
    for (const k of Object.keys(env)) {
      if (k.toLowerCase() === 'path') delete env[k];
    }
  }
  return {
    ...env,
    PO_AI_TEAM_CATALOG: fixtureCatalog,
    ...extra,
  };
}

test('setup.mjs runs parallel probes, skips deprecated/removed, orders by tier+rank, and writes valid draft', async () => {
  const tmp = makeTempDir();
  const outPath = path.join(tmp, 'custom-draft.json');
  const probeLog = path.join(tmp, 'probed.jsonl');
  try {
    const modeMap = {
      'fake-a': 'ok',
      'fake-b': 'quota',
      'nosafe-a': 'billing',
    };

    const res = await spawnTool(
      process.execPath,
      [
        setupCli,
        '--po-tool',
        'fake',
        '--out',
        outPath,
        '--concurrency',
        '4',
        '--timeout',
        '30',
      ],
      {
        env: baseEnv({
          PATH: path.dirname(process.execPath),
          PO_AI_TEAM_HOME: tmp,
          FAKE_TOOL_BIN: fakeBin,
          FAKE_NOSAFE_BIN: fakeBin,
          FAKE_MODE_MAP: JSON.stringify(modeMap),
          FAKE_LOG_FILE: probeLog,
        }),
      },
    );

    assert.equal(res.code, 0, res.output);
    assert.ok(fs.existsSync(outPath), 'draft file should be written');
    assert.equal(fs.existsSync(path.join(tmp, 'team.json')), false, 'team.json must not be touched');

    const draft = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.deepEqual(validateTeam(draft), []);
    assert.equal(draft.version, 1);
    assert.equal(draft.po.tool, 'fake');
    assert.equal(draft.allow_po_model_autonomous, false);
    assert.equal(draft.cleanup, 'ask');

    // Tool entries: autonomous_consent=false, plan=null, normalized forward slashes
    assert.ok(draft.tools.fake);
    assert.ok(draft.tools['fake-nosafe']);
    assert.equal(draft.tools.fake.autonomous_consent, false);
    assert.equal(draft.tools.fake.plan, null);
    assert.ok(!draft.tools.fake.path.includes('\\'), `path not normalized: ${draft.tools.fake.path}`);
    assert.equal(draft.tools['fake-nosafe'].autonomous_consent, false);
    assert.equal(draft.tools['fake-nosafe'].plan, null);
    assert.ok(!draft.tools['fake-nosafe'].path.includes('\\'));

    // Models: active only, ordered by tier then rank
    // junior rank 1 (fake:fake-a), mid rank 1 (fake-nosafe:nosafe-a), mid rank 2 (fake:fake-b)
    assert.deepEqual(
      draft.models.map((m) => `${m.tool}:${m.id}`),
      ['fake:fake-a', 'fake-nosafe:nosafe-a', 'fake:fake-b'],
    );
    assert.equal(draft.models[0].status, 'available');
    assert.equal(draft.models[0].po_quota, true);
    assert.equal(draft.models[1].status, 'billing');
    assert.equal(draft.models[1].po_quota, false);
    assert.equal(draft.models[2].status, 'quota');
    assert.equal(draft.models[2].po_quota, true);

    // Deprecated and removed models must NEVER be probed
    const probedEntries = fs
      .readFileSync(probeLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const probedModels = probedEntries.map((e) => e.model).sort();
    assert.deepEqual(probedModels, ['fake-a', 'fake-b', 'nosafe-a']);
    assert.ok(!probedModels.includes('fake-deprecated'));
    assert.ok(!probedModels.includes('fake-removed'));

    // Human table output includes tier, tool:id, status, and draft path
    assert.match(res.output, /junior/);
    assert.match(res.output, /fake:fake-a/);
    assert.match(res.output, /available/);
    assert.match(res.output, /fake-nosafe:nosafe-a/);
    assert.match(res.output, /billing/);
    assert.match(res.output, /fake:fake-b/);
    assert.match(res.output, /quota/);
    assert.ok(res.output.includes(outPath), `expected draft path ${outPath} in output:\n${res.output}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('setup.mjs respects --only and defaults --out to PO_AI_TEAM_HOME/team.draft.json', async () => {
  const tmp = makeTempDir();
  const probeLog = path.join(tmp, 'probed-only.jsonl');
  try {
    const res = await spawnTool(
      process.execPath,
      [setupCli, '--po-tool', 'claude', '--only', 'fake', '--concurrency', '2'],
      {
        env: baseEnv({
          PATH: path.dirname(process.execPath),
          PO_AI_TEAM_HOME: tmp,
          FAKE_TOOL_BIN: fakeBin,
          FAKE_NOSAFE_BIN: fakeBin,
          FAKE_MODE: 'ok',
          FAKE_LOG_FILE: probeLog,
        }),
      },
    );

    assert.equal(res.code, 0, res.output);
    const defaultOut = path.join(tmp, 'team.draft.json');
    assert.ok(fs.existsSync(defaultOut), `expected default draft at ${defaultOut}`);

    const draft = JSON.parse(fs.readFileSync(defaultOut, 'utf8'));
    assert.deepEqual(validateTeam(draft), []);
    assert.deepEqual(Object.keys(draft.tools), ['fake']);
    assert.deepEqual(
      draft.models.map((m) => `${m.tool}:${m.id}`),
      ['fake:fake-a', 'fake:fake-b'],
    );
    assert.ok(draft.models.every((m) => m.status === 'available'));
    assert.ok(draft.models.every((m) => m.po_quota === false));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('setup.mjs normalizes Windows-style backslash paths in draft output', async () => {
  const { buildDraftTeam } = await import('../skills/po-ai-team/scripts/setup.mjs');
  const draft = buildDraftTeam({
    poTool: 'claude',
    detected: [
      {
        tool: 'agy',
        path: 'C:\\tools\\agy\\bin\\agy.exe',
        version: '1.0.0',
        models: ['gemini-4-neon-high'],
      },
    ],
    probed: [
      {
        catalogModel: {
          tool: 'agy',
          id: 'gemini-4-neon',
          default_variant: 'gemini-4-neon-high',
          tier: 'mid',
          rank: 2,
        },
        probeResult: {
          tool: 'agy',
          model: 'gemini-4-neon-high',
          status: 'available',
          reason: null,
          checked: '2026-12-06',
        },
      },
    ],
  });

  assert.deepEqual(validateTeam(draft), []);
  assert.equal(draft.tools.agy.path, 'C:/tools/agy/bin/agy.exe');
  assert.equal(draft.tools.agy.autonomous_consent, false);
  assert.equal(draft.tools.agy.plan, null);
  assert.equal(draft.po.tool, 'claude');
  assert.equal(draft.models[0].po_quota, false);
});

test('setup.mjs probes run concurrently rather than strictly sequentially', async () => {
  const tmp = makeTempDir();
  const outPath = path.join(tmp, 'parallel-draft.json');
  const timingLog = path.join(tmp, 'timing.jsonl');
  const barrierDir = path.join(tmp, 'barrier');
  fs.mkdirSync(barrierDir, { recursive: true });
  try {
    const res = await spawnTool(
      process.execPath,
      [setupCli, '--po-tool', 'claude', '--out', outPath, '--concurrency', '3'],
      {
        env: baseEnv({
          PATH: path.dirname(process.execPath),
          PO_AI_TEAM_HOME: tmp,
          FAKE_TOOL_BIN: fakeBin,
          FAKE_NOSAFE_BIN: fakeBin,
          FAKE_MODE: 'ok',
          FAKE_DELAY_MS: '150',
          FAKE_BARRIER_DIR: barrierDir,
          FAKE_BARRIER_COUNT: '2',
          FAKE_BARRIER_TIMEOUT_MS: '8000',
          FAKE_TIMING_LOG: timingLog,
        }),
      },
    );
    assert.equal(res.code, 0, res.output);
    const draft = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.equal(draft.models.length, 3);
    assert.ok(draft.models.every((m) => m.status === 'available'));

    const entries = fs
      .readFileSync(timingLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.equal(entries.length, 3);
    let overlappingPairs = 0;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        if (entries[i].start < entries[j].end && entries[j].start < entries[i].end) {
          overlappingPairs++;
        }
      }
    }
    assert.ok(
      overlappingPairs >= 1,
      `expected at least two probe intervals to overlap, got: ${JSON.stringify(entries)}`,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('setup.mjs exits 1 when --po-tool is missing', async () => {
  const res = await spawnTool(process.execPath, [setupCli], { env: baseEnv() });
  assert.equal(res.code, 1);
  assert.match(res.output, /--po-tool/);
});
