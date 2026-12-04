import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderScript = path.join(rootDir, 'scripts', 'render-readme.mjs');
const checkScript = path.join(rootDir, 'scripts', 'check-publish.mjs');

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-check-'));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });

  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'po-ai-team', version: '0.1.0' }, null, 2) + '\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, '.claude-plugin', 'marketplace.json'),
    JSON.stringify(
      {
        name: 'po-ai-team',
        plugins: [{ name: 'po-ai-team', source: './', version: '0.1.0' }],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  const stub = '# Test\n\n<!-- models:start -->\n<!-- models:end -->\n';
  fs.writeFileSync(path.join(dir, 'README.md'), stub, 'utf8');
  fs.writeFileSync(path.join(dir, 'README.pt-BR.md'), stub, 'utf8');
  execFileSync(process.execPath, [renderScript, '--cwd', dir], { stdio: 'pipe' });

  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'pipe' });
  return dir;
}

function runCheck(dir) {
  return spawnSync(process.execPath, [checkScript, '--cwd', dir], {
    encoding: 'utf8',
  });
}

test('check-publish passes on clean temp repo and allows %LOCALAPPDATA%\\agy and noreply@', () => {
  const dir = makeTempRepo();
  try {
    fs.writeFileSync(
      path.join(dir, 'safe.md'),
      'Use %LOCALAPPDATA%\\agy\\bin\\agy.exe and noreply@example.com.\n',
      'utf8',
    );
    execFileSync('git', ['add', 'safe.md'], { cwd: dir, stdio: 'pipe' });

    const res = runCheck(dir);
    assert.equal(res.status, 0, `expected exit 0, got ${res.status}: ${res.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check-publish fails when a tracked file contains a Windows user path', () => {
  const dir = makeTempRepo();
  try {
    const leaked = ['C:', 'Users', 'fulano', 'x'].join('\\');
    fs.writeFileSync(path.join(dir, 'leak-win.txt'), `path = ${leaked}\n`, 'utf8');
    execFileSync('git', ['add', 'leak-win.txt'], { cwd: dir, stdio: 'pipe' });

    const res = runCheck(dir);
    assert.equal(res.status, 1, 'expected exit 1 for Windows user path');
    assert.match(res.stderr + res.stdout, /leak-win\.txt/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check-publish fails on macOS /Users, Linux /home, and non-noreply emails', () => {
  const dir = makeTempRepo();
  try {
    const macLeak = ['', 'Users', 'alice', 'repo'].join('/');
    const linuxLeak = ['', 'home', 'bob', 'repo'].join('/');
    const mailLeak = ['person', 'example.com'].join('@');
    fs.writeFileSync(path.join(dir, 'leak-mac.txt'), `${macLeak}\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'leak-linux.txt'), `${linuxLeak}\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'leak-mail.txt'), `${mailLeak}\n`, 'utf8');
    execFileSync('git', ['add', 'leak-mac.txt', 'leak-linux.txt', 'leak-mail.txt'], {
      cwd: dir,
      stdio: 'pipe',
    });

    const res = runCheck(dir);
    const out = res.stderr + res.stdout;
    assert.equal(res.status, 1);
    assert.match(out, /leak-mac\.txt/);
    assert.match(out, /leak-linux\.txt/);
    assert.match(out, /leak-mail\.txt/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check-publish fails on stale README tables and version mismatch', () => {
  const dir = makeTempRepo();
  try {
    fs.writeFileSync(
      path.join(dir, 'README.md'),
      '# Test\n\n<!-- models:start -->\nstale\n<!-- models:end -->\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, '.claude-plugin', 'marketplace.json'),
      JSON.stringify(
        {
          name: 'po-ai-team',
          plugins: [{ name: 'po-ai-team', source: './', version: '9.9.9' }],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const res = runCheck(dir);
    const out = res.stderr + res.stdout;
    assert.equal(res.status, 1);
    assert.match(out, /README/i);
    assert.match(out, /version/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check-publish passes on real repo and CI workflow exists', () => {
  const res = runCheck(rootDir);
  assert.equal(res.status, 0, `check-publish failed on real repo:\n${res.stderr}\n${res.stdout}`);

  const workflowPath = path.join(rootDir, '.github', 'workflows', 'test.yml');
  assert.ok(fs.existsSync(workflowPath), '.github/workflows/test.yml must exist');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.ok(workflow.includes('windows-latest'));
  assert.ok(workflow.includes('macos-latest'));
  assert.ok(workflow.includes('ubuntu-latest'));
  assert.ok(workflow.includes('npm test'));
  assert.ok(workflow.includes('npm run check'));
});
