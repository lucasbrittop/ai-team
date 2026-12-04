import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../skills/po-ai-team/scripts/lib/catalog.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillDir = path.join(rootDir, 'skills', 'po-ai-team');

const REQUIRED_PROVIDER_SECTIONS = [
  'Install & login',
  'Find it',
  'Run headless',
  'Models',
  'Quota & errors',
  'Stalls',
  'When this tool is the PO',
];

function collectMarkdownFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

function countWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

test('SKILL.md is at most 1500 words and contains required workflow phrases', () => {
  const skillPath = path.join(skillDir, 'SKILL.md');
  const content = fs.readFileSync(skillPath, 'utf8');
  const words = countWords(content);

  assert.ok(words <= 1500, `SKILL.md has ${words} words (limit is 1500)`);
  assert.ok(content.includes('team.mjs next'), 'SKILL.md must mention "team.mjs next"');
  assert.ok(content.includes('watch.mjs'), 'SKILL.md must mention "watch.mjs"');
  assert.ok(content.includes('report.md'), 'SKILL.md must mention "report.md"');
  assert.match(content, /never push/i, 'SKILL.md must include "never push"');
});

test('setup.md exists and is non-empty', () => {
  const setupPath = path.join(skillDir, 'setup.md');
  assert.ok(fs.existsSync(setupPath), 'skills/po-ai-team/setup.md must exist');
  const content = fs.readFileSync(setupPath, 'utf8').trim();
  assert.ok(content.length > 0, 'skills/po-ai-team/setup.md must not be empty');
});

test('every tool in tools.json has a provider manual with the exact 7 required sections', () => {
  const { tools } = loadCatalog();
  for (const tool of tools) {
    const manualPath = path.join(skillDir, 'providers', `${tool.id}.md`);
    assert.ok(fs.existsSync(manualPath), `Missing provider manual: providers/${tool.id}.md`);
    const content = fs.readFileSync(manualPath, 'utf8');
    const headings = [...content.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1]);
    assert.deepEqual(
      headings,
      REQUIRED_PROVIDER_SECTIONS,
      `providers/${tool.id}.md must have exact ## sections: ${REQUIRED_PROVIDER_SECTIONS.join(', ')}`,
    );
  }
});

test('commands/setup.md has frontmatter description and references skills/po-ai-team/setup.md', () => {
  const cmdPath = path.join(rootDir, 'commands', 'setup.md');
  assert.ok(fs.existsSync(cmdPath), 'commands/setup.md must exist');
  const content = fs.readFileSync(cmdPath, 'utf8');
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fmMatch, 'commands/setup.md must begin with YAML frontmatter');
  assert.match(
    fmMatch[1],
    /^description:\s*Detect your AI coding tools and build your team\s*$/m,
    'commands/setup.md frontmatter must have the required description',
  );
  assert.ok(
    content.includes('skills/po-ai-team/setup.md'),
    'commands/setup.md must reference skills/po-ai-team/setup.md',
  );
});

test('no skill markdown file requires Claude-Code-only tools', () => {
  const forbiddenRe = /run_in_background|TaskCreate|Monitor tool/;
  const mdFiles = collectMarkdownFiles(skillDir);
  assert.ok(mdFiles.length > 0, 'Expected markdown files in skills/po-ai-team/');
  for (const file of mdFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(rootDir, file);
    assert.doesNotMatch(
      content,
      forbiddenRe,
      `${rel} must not reference Claude-Code-only tools (run_in_background, TaskCreate, Monitor tool)`,
    );
  }
});
