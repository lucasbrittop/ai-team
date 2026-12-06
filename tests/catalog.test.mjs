import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIERS,
  tierIndex,
  loadCatalog,
  validateCatalog,
} from '../skills/po-ai-team/scripts/lib/catalog.mjs';

const EXPECTED_TOOLS = [
  'agy',
  'codex',
  'grok',
  'copilot',
  'claude',
  'qwen',
  'cursor',
  'opencode',
];

test('TIERS and tierIndex match contract', () => {
  assert.deepEqual(TIERS, ['junior', 'mid', 'senior', 'principal']);
  assert.equal(tierIndex('junior'), 0);
  assert.equal(tierIndex('mid'), 1);
  assert.equal(tierIndex('senior'), 2);
  assert.equal(tierIndex('principal'), 3);
  assert.equal(tierIndex('boss'), -1);
});

test('validateCatalog(loadCatalog()) returns no errors', () => {
  const cat = loadCatalog();
  const errors = validateCatalog(cat);
  assert.deepEqual(errors, []);
});

test('catalog contains exact set of 8 tools', () => {
  const { tools } = loadCatalog();
  const ids = tools.map((t) => t.id).sort();
  assert.deepEqual(ids, [...EXPECTED_TOOLS].sort());
});

test('all models satisfy referential integrity, unique rank per tool, valid variants and dates', () => {
  const { tools, models } = loadCatalog();
  const toolIds = new Set(tools.map((t) => t.id));
  const ranksByTool = new Map();

  for (const m of models) {
    assert.ok(toolIds.has(m.tool), `unknown tool ${m.tool}`);
    assert.ok(TIERS.includes(m.tier), `invalid tier ${m.tier}`);
    assert.ok(
      m.variants.includes(m.default_variant),
      `default_variant ${m.default_variant} not in variants for ${m.tool}:${m.id}`,
    );
    assert.ok(['cli', 'docs'].includes(m.source), `invalid source ${m.source}`);
    assert.match(m.checked, /^\d{4}-\d{2}-\d{2}$/);

    if (!ranksByTool.has(m.tool)) ranksByTool.set(m.tool, new Set());
    const seen = ranksByTool.get(m.tool);
    assert.ok(!seen.has(m.rank), `duplicate rank ${m.rank} for tool ${m.tool}`);
    seen.add(m.rank);
  }
});

test('agy tool entry matches verified CLI configuration', () => {
  const { tools } = loadCatalog();
  const agy = tools.find((t) => t.id === 'agy');
  assert.ok(agy);
  assert.equal(agy.source, 'cli');
  assert.ok(agy.known_paths.win.includes('%LOCALAPPDATA%\\agy\\bin\\agy.exe'));
  for (const flag of ['-p', '--model', '--print-timeout', '0']) {
    assert.ok(agy.headless.base.includes(flag), `agy headless.base missing ${flag}`);
  }
  assert.deepEqual(agy.headless.autonomous, [
    '--mode',
    'accept-edits',
    '--dangerously-skip-permissions',
  ]);
  assert.deepEqual(agy.headless.safe, ['--mode', 'accept-edits']);
  assert.ok(agy.quota_patterns.includes('429'));
  assert.ok(agy.quota_patterns.includes('RESOURCE_EXHAUSTED'));
  assert.ok(agy.session, 'agy must define a session block');
  assert.equal(agy.session.source, 'cli');
  assert.deepEqual(agy.session.resume_args, ['--conversation', '{session}']);
  assert.equal(agy.session.id_source, 'json_output');
  assert.deepEqual(agy.session.json_args, ['--output-format', 'json']);
  assert.deepEqual(agy.session.delete_args, ['conversations', 'clean', '--yes', '{session}']);
});

test('every tool in catalog has a valid session block and invalid session blocks are caught', () => {
  const cat = loadCatalog();
  for (const tool of cat.tools) {
    assert.ok(tool.session && typeof tool.session === 'object', `${tool.id} missing session block`);
    assert.ok(['cli', 'docs'].includes(tool.session.source), `${tool.id} invalid session.source`);
    assert.ok(
      tool.session.id_source === null || ['json_output', 'list_command'].includes(tool.session.id_source),
      `${tool.id} invalid session.id_source`,
    );
  }

  const badSession = {
    tools: cat.tools.map((t, i) =>
      i === 0
        ? {
            ...t,
            session: {
              resume_args: ['--resume'], // missing {session}
              id_source: 'magic',
              list_args: 'bad',
              delete_args: ['clean'], // missing {session}
              source: 'blog',
            },
          }
        : t,
    ),
    models: cat.models,
  };
  const errs = validateCatalog(badSession);
  assert.ok(errs.some((e) => e.includes('resume_args')), errs.join('; '));
  assert.ok(errs.some((e) => e.includes('id_source')), errs.join('; '));
  assert.ok(errs.some((e) => e.includes('list_args')), errs.join('; '));
  assert.ok(errs.some((e) => e.includes('delete_args')), errs.join('; '));
  assert.ok(errs.some((e) => e.includes('session.source')), errs.join('; '));
});

test('agy models match verified 2026-12-03 CLI catalog including orchestrators and removed entries', () => {
  const { models } = loadCatalog();
  const agyModels = models.filter((m) => m.tool === 'agy');
  const byId = new Map(agyModels.map((m) => [m.id, m]));

  const hydrogen = byId.get('gemini-4-hydrogen');
  assert.ok(hydrogen);
  assert.equal(hydrogen.source, 'cli');
  assert.equal(hydrogen.checked, '2026-12-03');
  assert.equal(hydrogen.tier, 'junior');
  assert.equal(hydrogen.rank, 1);
  assert.deepEqual(hydrogen.variants, [
    'gemini-4-hydrogen-low',
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-high',
    'gemini-4-hydrogen-xhigh',
  ]);
  assert.equal(hydrogen.default_variant, 'gemini-4-hydrogen-high');

  const neon = byId.get('gemini-4-neon');
  assert.ok(neon);
  assert.equal(neon.source, 'cli');
  assert.equal(neon.checked, '2026-12-03');
  assert.equal(neon.tier, 'mid');
  assert.equal(neon.rank, 2);
  assert.equal(neon.default_variant, 'gemini-4-neon-high');

  const carbon = byId.get('gemini-4-carbon');
  assert.ok(carbon);
  assert.equal(carbon.source, 'cli');
  assert.equal(carbon.checked, '2026-12-03');
  assert.equal(carbon.tier, 'principal');
  assert.equal(carbon.rank, 5);
  assert.deepEqual(carbon.variants, [
    'gemini-4-carbon-low',
    'gemini-4-carbon-medium',
    'gemini-4-carbon-high',
  ]);
  assert.equal(carbon.default_variant, 'gemini-4-carbon-medium');

  const sonnet = byId.get('claude-sonnet-5-5');
  assert.ok(sonnet);
  assert.equal(sonnet.tier, 'senior');
  assert.equal(sonnet.rank, 4);
  assert.deepEqual(sonnet.variants, [
    'claude-sonnet-5-5-low',
    'claude-sonnet-5-5-medium',
    'claude-sonnet-5-5-high',
  ]);

  const opus = byId.get('claude-opus-5-5');
  assert.ok(opus);
  assert.equal(opus.tier, 'principal');
  assert.equal(opus.rank, 7);
  assert.deepEqual(opus.variants, [
    'claude-opus-5-5-low',
    'claude-opus-5-5-medium',
    'claude-opus-5-5-high',
  ]);

  const orchNeon = byId.get('gemini-pro-orchestrator-neon');
  assert.ok(orchNeon);
  assert.equal(orchNeon.tier, 'senior');
  assert.equal(orchNeon.rank, 3);

  const orchCarbon = byId.get('gemini-pro-orchestrator');
  assert.ok(orchCarbon);
  assert.equal(orchCarbon.tier, 'principal');
  assert.equal(orchCarbon.rank, 6);

  const orchArgon = byId.get('gemini-pro-orchestrator-argon');
  assert.ok(orchArgon);
  assert.equal(orchArgon.status, 'deprecated');
  assert.equal(orchArgon.rank, 8);

  const argon = agyModels.find((m) => m.id.includes('argon') && m.status === 'removed');
  assert.ok(argon, 'removed Argon entry must exist');
  assert.equal(argon.status_date, '2026-11-30');
  assert.equal(argon.rank, 9);

  const flash = agyModels.find((m) => m.id.includes('flash') && m.status === 'removed');
  assert.ok(flash, 'removed Flash entry must exist');
  assert.equal(flash.status_date, '2026-11-30');
  assert.equal(flash.rank, 10);
});

test('active models sorted by rank have non-decreasing tierIndex per tool', () => {
  const { tools, models } = loadCatalog();
  for (const tool of tools) {
    const active = models
      .filter((m) => m.tool === tool.id && m.status === 'active')
      .sort((a, b) => a.rank - b.rank);
    for (let i = 1; i < active.length; i++) {
      const prev = active[i - 1];
      const curr = active[i];
      assert.ok(
        tierIndex(prev.tier) <= tierIndex(curr.tier),
        `${tool.id}: rank ${prev.rank} (${prev.id}, ${prev.tier}) precedes rank ${curr.rank} (${curr.id}, ${curr.tier})`,
      );
    }
  }
});

test('validateCatalog reports invalid tier name', () => {
  const cat = loadCatalog();
  const mutated = {
    tools: cat.tools,
    models: cat.models.map((m, idx) => (idx === 0 ? { ...m, tier: 'boss' } : m)),
  };
  const errors = validateCatalog(mutated);
  assert.ok(errors.length > 0, 'expected validation errors');
  assert.ok(
    errors.some((e) => e.includes('boss')),
    `expected an error containing "boss", got: ${errors.join('; ')}`,
  );
});

test('loadCatalog respects PO_AI_TEAM_CATALOG env override', () => {
  const prev = process.env.PO_AI_TEAM_CATALOG;
  try {
    process.env.PO_AI_TEAM_CATALOG = './skills/po-ai-team/data';
    const cat = loadCatalog();
    assert.equal(cat.tools.length, 8);
  } finally {
    if (prev === undefined) delete process.env.PO_AI_TEAM_CATALOG;
    else process.env.PO_AI_TEAM_CATALOG = prev;
  }
});

