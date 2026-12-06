import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnTool } from '../skills/po-ai-team/scripts/lib/spawn.mjs';
import { loadCatalog, validateCatalog } from '../skills/po-ai-team/scripts/lib/catalog.mjs';
import { parseModelsOutput } from '../skills/po-ai-team/scripts/detect.mjs';
import { buildProbeArgs, PROBE_PROMPT } from '../skills/po-ai-team/scripts/probe.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureCatalog = path.join(__dirname, 'fixtures', 'catalog');
const fakeBin =
  process.platform === 'win32'
    ? path.join(__dirname, 'fixtures', 'fake-tool.cmd')
    : path.join(__dirname, 'fixtures', 'fake-tool.mjs');

const detectCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'detect.mjs');
const probeCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'probe.mjs');

function baseEnv(extra = {}) {
  const env = { ...process.env };
  // Clear Path/PATH case-insensitively on win32 if caller sets PATH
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

test('detect finds fake tool via known_paths and parses models', async () => {
  const res = await spawnTool(process.execPath, [detectCli, '--json'], {
    env: baseEnv({ FAKE_TOOL_BIN: fakeBin }),
  });
  assert.equal(res.code, 0, res.output);
  const found = JSON.parse(res.output);
  assert.equal(found.length, 1);
  assert.equal(found[0].tool, 'fake');
  assert.equal(found[0].path, fakeBin);
  assert.match(found[0].version, /1\.0\.0/);
  assert.deepEqual(found[0].models, ['fake-a', 'fake-b']);
});

test('detect returns empty array when PATH is empty and no known_paths match', async () => {
  const env = baseEnv({ PATH: '' });
  delete env.FAKE_TOOL_BIN;
  delete env.FAKE_NOSAFE_BIN;
  const res = await spawnTool(process.execPath, [detectCli, '--json'], { env });
  assert.equal(res.code, 0, res.output);
  const found = JSON.parse(res.output);
  assert.deepEqual(found, []);
});

test('probe maps ok -> available, noaccess -> unavailable, quota -> quota', async () => {
  const okRes = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'ok' }) },
  );
  assert.equal(okRes.code, 0, okRes.output);
  const okJson = JSON.parse(okRes.output);
  assert.equal(okJson.tool, 'fake');
  assert.equal(okJson.model, 'fake-a');
  assert.equal(okJson.status, 'available');
  assert.match(okJson.checked, /^\d{4}-\d{2}-\d{2}$/);

  const noAccessRes = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'noaccess' }) },
  );
  assert.equal(noAccessRes.code, 0, noAccessRes.output);
  const noAccessJson = JSON.parse(noAccessRes.output);
  assert.equal(noAccessJson.status, 'unavailable');

  const quotaRes = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'quota' }) },
  );
  assert.equal(quotaRes.code, 0, quotaRes.output);
  const quotaJson = JSON.parse(quotaRes.output);
  assert.equal(quotaJson.status, 'quota');

  const billingRes = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'billing' }) },
  );
  assert.equal(billingRes.code, 0, billingRes.output);
  const billingJson = JSON.parse(billingRes.output);
  assert.equal(billingJson.status, 'billing');
  assert.match(billingJson.reason, /Credit balance is too low/i);

  const loginRes = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'login' }) },
  );
  assert.equal(loginRes.code, 0, loginRes.output);
  const loginJson = JSON.parse(loginRes.output);
  assert.equal(loginJson.status, 'error');
  assert.equal(loginJson.reason, 'needs_login');
});

test('fixture catalog is schema-valid', () => {
  const cat = loadCatalog(fixtureCatalog);
  assert.deepEqual(validateCatalog(cat), []);
});

test('probe uses safe args and fixed prompt, never autonomous args', async () => {
  const { tools } = loadCatalog(fixtureCatalog);
  const fakeTool = tools.find((t) => t.id === 'fake');
  const args = buildProbeArgs(fakeTool, 'fake-a');
  assert.ok(args.includes(PROBE_PROMPT));
  assert.ok(args.includes('--safe'));
  assert.ok(!args.includes('--autonomous'));

  const res = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin],
    { env: baseEnv({ FAKE_MODE: 'echoargs' }) },
  );
  assert.equal(res.code, 0, res.output);
  const json = JSON.parse(res.output);
  assert.equal(json.status, 'available');
});

test('parseModelsOutput skips headers, dividers, and progress lines', () => {
  const sample = [
    '\x1b[2KFetching available models...',
    'MODEL\tDESCRIPTION',
    '-----   -----------',
    'gemini-4-neon-high\tGemini 4 Neon High',
    'claude-sonnet-5-5-medium\tClaude Sonnet 5.5',
  ].join('\n');
  assert.deepEqual(parseModelsOutput(sample, 'first_column'), [
    'gemini-4-neon-high',
    'claude-sonnet-5-5-medium',
  ]);
  assert.deepEqual(
    parseModelsOutput('Loading...\nopenai/gpt-6.1-terra\nanthropic/claude-sonnet-5-5\n', 'lines'),
    ['openai/gpt-6.1-terra', 'anthropic/claude-sonnet-5-5'],
  );
});

test('probe times out a hanging tool within timeout budget', async () => {
  const start = Date.now();
  const res = await spawnTool(
    process.execPath,
    [probeCli, '--tool', 'fake', '--model', 'fake-a', '--path', fakeBin, '--timeout', '2'],
    { env: baseEnv({ FAKE_MODE: 'hang' }) },
  );
  const elapsed = Date.now() - start;
  assert.equal(res.code, 0, res.output);
  const json = JSON.parse(res.output);
  assert.equal(json.status, 'error');
  assert.equal(json.reason, 'timeout');
  assert.ok(elapsed < 10_000, `expected < 10s, took ${elapsed}ms`);
});
