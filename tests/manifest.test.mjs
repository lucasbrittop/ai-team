import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, relPath), 'utf8'));
}

test('plugin.json has valid metadata and semver version', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  assert.equal(plugin.name, 'po-ai-team');
  assert.equal(plugin.author?.name, 'Lucas Britto');
  assert.equal(plugin.license, 'MIT');
  assert.equal(plugin.repository, 'https://github.com/lucasbrittop/po-ai-team');
  assert.match(plugin.version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/);
});

test('marketplace.json references po-ai-team plugin with matching version', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.equal(marketplace.name, 'po-ai-team');
  assert.equal(marketplace.owner?.name, 'Lucas Britto');
  assert.ok(Array.isArray(marketplace.plugins), 'marketplace.plugins must be an array');
  assert.equal(marketplace.plugins.length, 1);
  const entry = marketplace.plugins[0];
  assert.equal(entry.name, 'po-ai-team');
  assert.equal(entry.source, './');
  assert.equal(entry.version, plugin.version);
});

test('skills/po-ai-team/SKILL.md starts with valid frontmatter', () => {
  const skillPath = path.join(rootDir, 'skills', 'po-ai-team', 'SKILL.md');
  const content = fs.readFileSync(skillPath, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, 'SKILL.md must begin with YAML frontmatter delimited by ---');
  const frontmatter = match[1];
  assert.match(frontmatter, /^name:\s*po-ai-team\s*$/m);
  assert.match(frontmatter, /^description:\s*.+$/m);
});
