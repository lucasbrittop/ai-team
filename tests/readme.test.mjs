import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../skills/po-ai-team/scripts/lib/catalog.mjs';
import { renderTables } from '../scripts/render-readme.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderScript = path.join(rootDir, 'scripts', 'render-readme.mjs');

function makeSyntheticCatalog() {
  return {
    tools: [
      {
        id: 'alpha',
        name: 'Alpha CLI',
        vendor: 'Alpha Corp',
        docs_url: 'https://alpha.example/docs',
        source: 'cli',
        checked: '2026-12-01',
      },
      {
        id: 'beta',
        name: 'Beta CLI',
        vendor: 'Beta Inc',
        docs_url: 'https://beta.example/docs',
        source: 'docs',
        checked: '2026-12-02',
      },
    ],
    models: [
      {
        tool: 'alpha',
        id: 'alpha-strong',
        name: 'Alpha Strong',
        tier: 'senior',
        rank: 2,
        variants: ['alpha-strong'],
        default_variant: 'alpha-strong',
        summary_en: 'Strong model for tough work.',
        summary_pt: 'Modelo forte para trabalho difícil.',
        status: 'active',
        status_date: null,
        source: 'cli',
        checked: '2026-12-15',
      },
      {
        tool: 'alpha',
        id: 'alpha-small',
        name: 'Alpha Small',
        tier: 'junior',
        rank: 1,
        variants: ['alpha-small'],
        default_variant: 'alpha-small',
        summary_en: 'Fast cheap helper.',
        summary_pt: 'Ajudante rápido e barato.',
        status: 'active',
        status_date: null,
        source: 'cli',
        checked: '2026-12-03',
      },
      {
        tool: 'alpha',
        id: 'alpha-gone',
        name: 'Alpha Gone',
        tier: 'mid',
        rank: 3,
        variants: ['alpha-gone'],
        default_variant: 'alpha-gone',
        summary_en: 'No longer exists.',
        summary_pt: 'Não existe mais.',
        status: 'removed',
        status_date: '2026-11-30',
        source: 'cli',
        checked: '2026-12-03',
      },
      {
        tool: 'beta',
        id: 'beta-mid',
        name: 'Beta Mid',
        tier: 'mid',
        rank: 1,
        variants: ['beta-mid'],
        default_variant: 'beta-mid',
        summary_en: 'Everyday feature model.',
        summary_pt: 'Modelo para features do dia a dia.',
        status: 'active',
        status_date: null,
        source: 'docs',
        checked: '2026-12-10',
      },
    ],
  };
}

test('renderTables (en) renders one table per tool, ascending rank, badges, max date, omits removed', () => {
  const md = renderTables(makeSyntheticCatalog(), 'en');

  assert.match(md, /Updated 2026-12-15/);
  assert.ok(md.includes('Alpha CLI'), 'includes Alpha CLI heading');
  assert.ok(md.includes('Beta CLI'), 'includes Beta CLI heading');
  assert.ok(
    md.includes('| Model | Tier | What it\'s good at | Checked |'),
    'uses exact English column headers',
  );

  // Two tables (one per tool)
  const headerCount = md.split('| Model | Tier | What it\'s good at | Checked |').length - 1;
  assert.equal(headerCount, 2);

  // Ascending rank order: rank 1 before rank 2
  const idxSmall = md.indexOf('Alpha Small');
  const idxStrong = md.indexOf('Alpha Strong');
  assert.ok(idxSmall > -1 && idxStrong > -1 && idxSmall < idxStrong, 'rows sorted by ascending rank');

  // Badges
  assert.ok(md.includes('✅ CLI'), 'marks cli source with ✅ CLI');
  assert.ok(md.includes('📄 docs'), 'marks docs source with 📄 docs');

  // Omits removed models
  assert.ok(!md.includes('Alpha Gone'), 'omits removed model');
  assert.ok(!md.includes('alpha-gone'), 'omits removed model id');
});

test('renderTables (pt) uses Portuguese headers and summaries and omits removed', () => {
  const md = renderTables(makeSyntheticCatalog(), 'pt');

  assert.match(md, /2026-12-15/);
  assert.ok(
    md.includes('| Modelo | Nível | Pra que serve | Conferido |'),
    'uses exact Portuguese column headers',
  );
  assert.ok(md.includes('Ajudante rápido e barato.'));
  assert.ok(md.includes('Modelo forte para trabalho difícil.'));
  assert.ok(md.includes('✅ CLI'));
  assert.ok(md.includes('📄 docs'));
  assert.ok(!md.includes('Alpha Gone'));
});

test('renderTables on real catalog omits removed agy models and includes all 8 tools', () => {
  const catalog = loadCatalog();
  const en = renderTables(catalog, 'en');

  const headerCount = en.split('| Model | Tier | What it\'s good at | Checked |').length - 1;
  assert.equal(headerCount, catalog.tools.length);

  assert.ok(en.includes('Gemini 4 Hydrogen'));
  assert.ok(en.includes('Gemini 4 Neon'));
  assert.ok(en.indexOf('Gemini 4 Hydrogen') < en.indexOf('Gemini 4 Neon'));
  assert.ok(!en.includes('gemini-4-argon'), 'omits removed gemini-4-argon');
  assert.ok(!en.includes('gemini-4-flash'), 'omits removed gemini-4-flash');
});

test('render-readme.mjs writes tables between markers and --check detects drift', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-readme-'));
  try {
    const stub = '# Test\n\n<!-- models:start -->\nstale\n<!-- models:end -->\n';
    fs.writeFileSync(path.join(tmpDir, 'README.md'), stub, 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'README.pt-BR.md'), stub, 'utf8');

    // --check must fail when stale
    let checkFailed = false;
    try {
      execFileSync(process.execPath, [renderScript, '--check', '--cwd', tmpDir], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      checkFailed = err.status === 1;
    }
    assert.ok(checkFailed, '--check must exit 1 when README tables are stale');

    // Render updates both files
    execFileSync(process.execPath, [renderScript, '--cwd', tmpDir], {
      encoding: 'utf8',
      stdio: 'pipe',
    });

    // --check now passes
    execFileSync(process.execPath, [renderScript, '--check', '--cwd', tmpDir], {
      encoding: 'utf8',
      stdio: 'pipe',
    });

    const renderedEn = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf8');
    const renderedPt = fs.readFileSync(path.join(tmpDir, 'README.pt-BR.md'), 'utf8');
    assert.ok(renderedEn.includes('| Model | Tier | What it\'s good at | Checked |'));
    assert.ok(renderedPt.includes('| Modelo | Nível | Pra que serve | Conferido |'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('repo READMEs pass render-readme --check and docs exist', () => {
  for (const rel of [
    'README.md',
    'README.pt-BR.md',
    'docs/how-the-po-works.md',
    'docs/how-the-po-works.pt-BR.md',
    'CONTRIBUTING.md',
  ]) {
    assert.ok(fs.existsSync(path.join(rootDir, rel)), `${rel} must exist`);
  }

  execFileSync(process.execPath, [renderScript, '--check'], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: 'pipe',
  });
});
