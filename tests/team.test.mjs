import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TeamError,
  teamPath,
  readTeam,
  writeTeam,
  validateTeam,
  nextModel,
  markModel,
} from '../skills/po-ai-team/scripts/lib/team.mjs';
import { spawnTool } from '../skills/po-ai-team/scripts/lib/spawn.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const teamCli = path.resolve(__dirname, '..', 'skills', 'po-ai-team', 'scripts', 'team.mjs');

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-home-'));
}

function withTempHome(fn) {
  return async () => {
    const tmp = makeTempHome();
    const prev = process.env.PO_AI_TEAM_HOME;
    process.env.PO_AI_TEAM_HOME = tmp;
    try {
      await fn(tmp);
    } finally {
      if (prev === undefined) delete process.env.PO_AI_TEAM_HOME;
      else process.env.PO_AI_TEAM_HOME = prev;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
}

function baseTeam(models) {
  return {
    version: 1,
    updated: '2026-12-03T12:00:00Z',
    po: { tool: 'claude', model: 'claude-sonnet-5-5' },
    allow_po_model_autonomous: false,
    tools: {
      agy: {
        path: 'agy.exe',
        version: '1.0.0',
        plan: 'pro',
        autonomous_consent: true,
      },
      codex: {
        path: 'codex.cmd',
        version: '1.0.0',
        plan: 'plus',
        autonomous_consent: false,
      },
      claude: {
        path: 'claude.exe',
        version: '1.0.0',
        plan: 'pro',
        autonomous_consent: false,
      },
    },
    models,
  };
}

function m(overrides) {
  return {
    tool: 'agy',
    id: 'gemini-4-neon',
    variant: 'gemini-4-neon-high',
    tier: 'mid',
    status: 'available',
    reason: null,
    checked: '2026-12-03',
    quota_until: null,
    po_quota: false,
    ...overrides,
  };
}

const NOW = new Date('2026-12-03T12:00:00Z');
const TOMORROW = '2026-12-04T12:00:00Z';
const YESTERDAY = '2026-12-02T12:00:00Z';

test('teamPath uses PO_AI_TEAM_HOME when set', withTempHome(async (tmp) => {
  assert.equal(teamPath(), path.join(tmp, 'team.json'));
}));

test('writeTeam creates directory and readTeam loads team back', withTempHome(async (tmp) => {
  const nested = path.join(tmp, 'nested', 'dir');
  process.env.PO_AI_TEAM_HOME = nested;
  const team = baseTeam([m()]);
  writeTeam(team);
  assert.ok(fs.existsSync(path.join(nested, 'team.json')));
  const loaded = readTeam();
  assert.deepEqual(loaded, team);
}));

test('nextModel prefers same tier before escalating', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'quota', quota_until: TOMORROW }),
    m({ tool: 'codex', id: 'terra', variant: 'terra', tier: 'mid', status: 'available' }),
    m({ tool: 'agy', id: 'sonnet', variant: 'sonnet-med', tier: 'senior', status: 'available' }),
  ]);
  const pick = nextModel(team, { tier: 'mid', now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'codex:terra');
});

test('nextModel escalates tier when current tier is exhausted', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'hydrogen', variant: 'hydrogen-high', tier: 'junior', status: 'quota', quota_until: TOMORROW }),
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available' }),
  ]);
  const pick = nextModel(team, { tier: 'junior', now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'agy:neon');
});

test('nextModel never returns unavailable models', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'carbon', variant: 'carbon-med', tier: 'principal', status: 'unavailable', reason: 'no access' }),
  ]);
  const pick = nextModel(team, { tier: 'principal', now: NOW });
  assert.equal(pick, null);
});

test('nextModel skips billing and error models and validateTeam accepts them', () => {
  const team = baseTeam([
    m({ tool: 'claude', id: 'sonnet', variant: 'claude-sonnet-5-5', tier: 'mid', status: 'billing', reason: 'Credit balance is too low' }),
    m({ tool: 'agy', id: 'broken', variant: 'broken-v1', tier: 'mid', status: 'error', reason: 'timeout' }),
    m({ tool: 'codex', id: 'terra', variant: 'terra', tier: 'mid', status: 'available' }),
  ]);
  assert.deepEqual(validateTeam(team), []);
  const pick = nextModel(team, { tier: 'mid', now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'codex:terra');

  const onlyBillingAndError = baseTeam([
    m({ tool: 'claude', id: 'sonnet', variant: 'claude-sonnet-5-5', tier: 'mid', status: 'billing', reason: 'Credit balance is too low' }),
    m({ tool: 'agy', id: 'broken', variant: 'broken-v1', tier: 'mid', status: 'error', reason: 'needs_login' }),
  ]);
  assert.equal(nextModel(onlyBillingAndError, { tier: 'mid', now: NOW }), null);

  const markedBilling = markModel(team, 'codex:terra', { status: 'billing', reason: '402' });
  assert.equal(markedBilling.models[2].status, 'billing');
  const markedError = markModel(team, 'codex:terra', { status: 'error', reason: 'timeout' });
  assert.equal(markedError.models[2].status, 'error');
});

test('nextModel excludes po_quota by default and includes when allowPoQuota is true', () => {
  const team = baseTeam([
    m({ tool: 'claude', id: 'opus', variant: 'claude-opus-5-5', tier: 'principal', status: 'available', po_quota: true }),
  ]);
  assert.equal(nextModel(team, { tier: 'principal', now: NOW }), null);
  const pick = nextModel(team, { tier: 'principal', allowPoQuota: true, now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'claude:opus');
});

test('nextModel treats expired quota as available', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'quota', quota_until: YESTERDAY }),
    m({ tool: 'codex', id: 'terra', variant: 'terra', tier: 'mid', status: 'available' }),
  ]);
  const pick = nextModel(team, { tier: 'mid', now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'agy:neon');
});

test('nextModel respects exclude list', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available' }),
    m({ tool: 'codex', id: 'terra', variant: 'terra', tier: 'mid', status: 'available' }),
  ]);
  const pick = nextModel(team, { tier: 'mid', exclude: ['agy:neon'], now: NOW });
  assert.ok(pick);
  assert.equal(`${pick.tool}:${pick.id}`, 'codex:terra');
});

test('markModel updates model status, reason, and quota_until', () => {
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available' }),
  ]);
  const updated = markModel(team, 'agy:neon', {
    status: 'quota',
    reason: '429 RESOURCE_EXHAUSTED',
    quota_until: TOMORROW,
  });
  assert.equal(updated.models[0].status, 'quota');
  assert.equal(updated.models[0].reason, '429 RESOURCE_EXHAUSTED');
  assert.equal(updated.models[0].quota_until, TOMORROW);
});

test('readTeam throws TeamError for missing, corrupt, and old_version files', withTempHome(async (tmp) => {
  assert.throws(
    () => readTeam(),
    (err) => err instanceof TeamError && err.code === 'missing' && /run setup/i.test(err.message),
  );

  fs.writeFileSync(path.join(tmp, 'team.json'), '{not valid json', 'utf8');
  assert.throws(
    () => readTeam(),
    (err) => err instanceof TeamError && err.code === 'corrupt' && /run setup/i.test(err.message),
  );

  fs.writeFileSync(path.join(tmp, 'team.json'), JSON.stringify({ version: 0, models: [], tools: {} }), 'utf8');
  assert.throws(
    () => readTeam(),
    (err) => err instanceof TeamError && err.code === 'old_version' && /run setup/i.test(err.message),
  );
}));

test('CLI team.mjs show exits 5 with "run setup" on missing/corrupt/old_version', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };

  const missingRes = await spawnTool(process.execPath, [teamCli, 'show'], { env });
  assert.equal(missingRes.code, 5);
  assert.match(missingRes.output, /run setup/i);
  assert.doesNotMatch(missingRes.output, /\n\s+at /);

  fs.writeFileSync(path.join(tmp, 'team.json'), 'broken', 'utf8');
  const corruptRes = await spawnTool(process.execPath, [teamCli, 'show'], { env });
  assert.equal(corruptRes.code, 5);
  assert.match(corruptRes.output, /run setup/i);

  fs.writeFileSync(path.join(tmp, 'team.json'), JSON.stringify({ version: 0, models: [], tools: {} }), 'utf8');
  const oldRes = await spawnTool(process.execPath, [teamCli, 'show'], { env });
  assert.equal(oldRes.code, 5);
  assert.match(oldRes.output, /run setup/i);
}));

test('CLI team.mjs supports next, mark, show, and exit 6 on NONE', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };
  const team = baseTeam([
    m({ tool: 'agy', id: 'hydrogen', variant: 'hydrogen-high', tier: 'junior', status: 'available' }),
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available' }),
    m({ tool: 'claude', id: 'opus', variant: 'claude-opus-5-5', tier: 'principal', status: 'available', po_quota: true }),
  ]);
  writeTeam(team);

  const showRes = await spawnTool(process.execPath, [teamCli, 'show'], { env });
  assert.equal(showRes.code, 0);
  assert.match(showRes.output, /junior/i);
  assert.match(showRes.output, /agy:hydrogen/);
  assert.match(showRes.output, /agy:neon/);

  const nextRes = await spawnTool(process.execPath, [teamCli, 'next', '--tier', 'junior'], { env });
  assert.equal(nextRes.code, 0);
  assert.equal(JSON.parse(nextRes.output).id, 'hydrogen');

  const markRes = await spawnTool(
    process.execPath,
    [teamCli, 'mark', 'agy:hydrogen', 'quota', '--reason', '429', '--until', '2099-01-01T00:00:00Z'],
    { env },
  );
  assert.equal(markRes.code, 0);

  const nextAfterMark = await spawnTool(
    process.execPath,
    [teamCli, 'next', '--tier', 'junior', '--exclude', 'agy:neon'],
    { env },
  );
  assert.equal(nextAfterMark.code, 6);
  assert.equal(nextAfterMark.output.trim(), 'NONE');

  const nextPoQuota = await spawnTool(
    process.execPath,
    [teamCli, 'next', '--tier', 'junior', '--exclude', 'agy:neon', '--allow-po-quota'],
    { env },
  );
  assert.equal(nextPoQuota.code, 0);
  assert.equal(JSON.parse(nextPoQuota.output).id, 'opus');
}));

test('validateTeam returns [] for valid team and reports schema violations', () => {
  const valid = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available', po_quota: false }),
  ]);
  assert.deepEqual(validateTeam(valid), []);

  const badVersion = { ...valid, version: 2 };
  assert.ok(validateTeam(badVersion).some((e) => /version/i.test(e)));

  const badModel = baseTeam([
    m({ tool: 'ghost', id: '', variant: '', tier: 'boss', status: 'broken', po_quota: 'false' }),
  ]);
  const errs = validateTeam(badModel);
  assert.ok(errs.some((e) => /boss/i.test(e)), `expected bad tier error, got: ${errs.join('; ')}`);
  assert.ok(errs.some((e) => /status/i.test(e)), `expected bad status error, got: ${errs.join('; ')}`);
  assert.ok(errs.some((e) => /po_quota/i.test(e)), `expected po_quota error, got: ${errs.join('; ')}`);
  assert.ok(errs.some((e) => /ghost/i.test(e)), `expected unknown tool error, got: ${errs.join('; ')}`);
  assert.ok(errs.some((e) => /\bid\b/i.test(e)), `expected missing id error, got: ${errs.join('; ')}`);
  assert.ok(errs.some((e) => /\bvariant\b/i.test(e)), `expected missing variant error, got: ${errs.join('; ')}`);

  // cleanup preference: optional (treated as "ask"), accepts auto|ask|never, rejects invalid
  for (const mode of ['auto', 'ask', 'never']) {
    assert.deepEqual(validateTeam({ ...valid, cleanup: mode }), []);
  }
  const badCleanup = validateTeam({ ...valid, cleanup: 'always' });
  assert.ok(badCleanup.some((e) => /cleanup/i.test(e)), `expected cleanup error, got: ${badCleanup.join('; ')}`);
});

test('CLI team.mjs save --from validates and writes team.json', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const agyExe = path.join(binDir, 'agy.exe');
  const codexCmd = path.join(binDir, 'codex.cmd');
  const claudeExe = path.join(binDir, 'claude.exe');
  fs.writeFileSync(agyExe, '', 'utf8');
  fs.writeFileSync(codexCmd, '', 'utf8');
  fs.writeFileSync(claudeExe, '', 'utf8');

  const draftPath = path.join(tmp, 'draft.json');
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available', po_quota: false }),
  ]);
  team.tools.agy.path = agyExe.replace(/\\/g, '/');
  team.tools.codex.path = codexCmd.replace(/\\/g, '/');
  team.tools.claude.path = claudeExe.replace(/\\/g, '/');
  fs.writeFileSync(draftPath, JSON.stringify(team, null, 2), 'utf8');

  const res = await spawnTool(process.execPath, [teamCli, 'save', '--from', draftPath], { env });
  assert.equal(res.code, 0, res.output);
  assert.equal(res.output.trim(), `saved ${path.join(tmp, 'team.json')}`);
  assert.deepEqual(readTeam(), team);
}));

test('CLI team.mjs save --from normalizes backslash tool paths to forward slashes', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const agyExe = path.join(binDir, 'agy.exe');
  const codexCmd = path.join(binDir, 'codex.cmd');
  const claudeExe = path.join(binDir, 'claude.exe');
  fs.writeFileSync(agyExe, '', 'utf8');
  fs.writeFileSync(codexCmd, '', 'utf8');
  fs.writeFileSync(claudeExe, '', 'utf8');

  const draftPath = path.join(tmp, 'draft-slashes.json');
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available', po_quota: false }),
  ]);
  team.tools.agy.path = agyExe.replace(/\//g, '\\');
  team.tools.codex.path = codexCmd.replace(/\\/g, '/');
  team.tools.claude.path = claudeExe.replace(/\//g, '\\');
  fs.writeFileSync(draftPath, JSON.stringify(team, null, 2), 'utf8');

  const res = await spawnTool(process.execPath, [teamCli, 'save', '--from', draftPath], { env });
  assert.equal(res.code, 0, res.output);
  const saved = readTeam();
  assert.equal(saved.tools.agy.path, agyExe.replace(/\\/g, '/'));
  assert.equal(saved.tools.codex.path, codexCmd.replace(/\\/g, '/'));
  assert.equal(saved.tools.claude.path, claudeExe.replace(/\\/g, '/'));
  assert.ok(!saved.tools.agy.path.includes('\\'));
  assert.ok(!saved.tools.claude.path.includes('\\'));
}));

test('CLI team.mjs save --from exits 5 and writes nothing when a tool path does not exist', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };
  const missingPath = path.join(tmp, 'does-not-exist', 'agy.exe');
  const draftPath = path.join(tmp, 'missing-path.json');
  const team = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available', po_quota: false }),
  ]);
  team.tools = {
    agy: {
      path: missingPath,
      version: '1.0.0',
      plan: 'pro',
      autonomous_consent: true,
    },
  };
  fs.writeFileSync(draftPath, JSON.stringify(team, null, 2), 'utf8');

  const res = await spawnTool(process.execPath, [teamCli, 'save', '--from', draftPath], { env });
  assert.equal(res.code, 5, res.output);
  assert.match(res.output, /tool agy: executable not found at /);
  assert.equal(fs.existsSync(path.join(tmp, 'team.json')), false);
}));

test('CLI team.mjs save --from exits 5 and leaves file unchanged on bad tier or invalid JSON', withTempHome(async (tmp) => {
  const env = { ...process.env, PO_AI_TEAM_HOME: tmp };
  const original = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'mid', status: 'available', po_quota: false }),
  ]);
  writeTeam(original);
  const originalRaw = fs.readFileSync(path.join(tmp, 'team.json'), 'utf8');

  const badDraft = path.join(tmp, 'bad-tier.json');
  const badTeam = baseTeam([
    m({ tool: 'agy', id: 'neon', variant: 'neon-high', tier: 'boss', status: 'available', po_quota: false }),
  ]);
  fs.writeFileSync(badDraft, JSON.stringify(badTeam, null, 2), 'utf8');

  const res = await spawnTool(process.execPath, [teamCli, 'save', '--from', badDraft], { env });
  assert.equal(res.code, 5, res.output);
  assert.match(res.output, /boss/i);
  assert.equal(fs.readFileSync(path.join(tmp, 'team.json'), 'utf8'), originalRaw);

  const corruptDraft = path.join(tmp, 'corrupt.json');
  fs.writeFileSync(corruptDraft, '{not json', 'utf8');
  const corruptRes = await spawnTool(process.execPath, [teamCli, 'save', '--from', corruptDraft], { env });
  assert.equal(corruptRes.code, 5, corruptRes.output);
  assert.equal(fs.readFileSync(path.join(tmp, 'team.json'), 'utf8'), originalRaw);
}));
