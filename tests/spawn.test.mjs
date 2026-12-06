import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnTool, spawnToolDetached } from '../skills/po-ai-team/scripts/lib/spawn.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fakeMjs = path.join(__dirname, 'fixtures', 'fake-tool.mjs');
const fakeCmd = path.join(__dirname, 'fixtures', 'fake-tool.cmd');

async function waitForPidExit(pid, timeoutMs = 10_000) {
  if (!pid || typeof pid !== 'number') return;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err?.code !== 'EPERM') return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

test('spawnTool preserves args with spaces and quotes', async () => {
  const res = await spawnTool(process.execPath, [fakeMjs, 'a b', 'say "hi"'], {
    env: { ...process.env, FAKE_MODE: 'echoargs' },
  });
  assert.equal(res.timedOut, false);
  assert.equal(res.code, 0);
  assert.deepEqual(JSON.parse(res.output.trim()), ['a b', 'say "hi"']);
});

test('spawnTool times out and kills hanging process', async () => {
  const start = Date.now();
  const res = await spawnTool(process.execPath, [fakeMjs], {
    env: { ...process.env, FAKE_MODE: 'hang' },
    timeoutMs: 1000,
  });
  const elapsed = Date.now() - start;
  assert.equal(res.timedOut, true);
  assert.ok(elapsed < 8000, `expected quick timeout, took ${elapsed}ms`);
});

test(
  'spawnTool runs a .cmd shim on win32',
  { skip: process.platform !== 'win32' },
  async () => {
    const res = await spawnTool(
      fakeCmd,
      ['a b', 'say "hi"', 'C:\\Program Files\\Maria Silva\\brief.md', 'say "a & b"'],
      {
        env: { ...process.env, FAKE_MODE: 'echoargs' },
      },
    );
    assert.equal(res.timedOut, false);
    assert.equal(res.code, 0);
    assert.deepEqual(JSON.parse(res.output.trim()), [
      'a b',
      'say "hi"',
      'C:\\Program Files\\Maria Silva\\brief.md',
      'say "a & b"',
    ]);
  },
);

test(
  'spawnTool times out and kills hanging .cmd shim tree on win32',
  { skip: process.platform !== 'win32' },
  async () => {
    const start = Date.now();
    const res = await spawnTool(fakeCmd, [], {
      env: { ...process.env, FAKE_MODE: 'hang' },
      timeoutMs: 1000,
    });
    const elapsed = Date.now() - start;
    assert.equal(res.timedOut, true);
    assert.ok(elapsed < 8000, `expected quick timeout on .cmd, took ${elapsed}ms`);
  },
);

test('fake-tool.mjs supports models subcommand and fake modes', async () => {
  const modelsRes = await spawnTool(process.execPath, [fakeMjs, 'models']);
  assert.equal(modelsRes.code, 0);
  assert.equal(modelsRes.output.trim(), 'fake-a\tFake A\nfake-b\tFake B');

  const quotaRes = await spawnTool(process.execPath, [fakeMjs], {
    env: { ...process.env, FAKE_MODE: 'quota' },
  });
  assert.equal(quotaRes.code, 1);
  assert.match(quotaRes.output, /429 RESOURCE_EXHAUSTED/);

  const noAccessRes = await spawnTool(process.execPath, [fakeMjs], {
    env: { ...process.env, FAKE_MODE: 'noaccess' },
  });
  assert.equal(noAccessRes.code, 1);
  assert.match(noAccessRes.output, /403 PERMISSION_DENIED/);
});

test('spawnToolDetached launches process and writes output to logFile', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-spawn-'));
  const logFile = path.join(tmpDir, 'out.log');
  let pid = null;
  try {
    ({ pid } = spawnToolDetached(process.execPath, [fakeMjs], {
      cwd: os.tmpdir(),
      logFile,
      env: { ...process.env, FAKE_MODE: 'ok' },
    }));
    assert.equal(typeof pid, 'number');
    assert.ok(pid > 0);

    // Wait briefly for the detached short-lived process to flush output
    const deadline = Date.now() + 10_000;
    let content = '';
    while (Date.now() < deadline) {
      if (fs.existsSync(logFile)) {
        content = fs.readFileSync(logFile, 'utf8');
        if (content.includes('OK')) break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(content, /OK/);
  } finally {
    await waitForPidExit(pid, 10_000);
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test(
  'spawnToolDetached captures output from a .cmd shim on win32',
  { skip: process.platform !== 'win32' },
  async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-spawn-cmd-'));
    const logFile = path.join(tmpDir, 'out.log');
    let pid = null;
    try {
      ({ pid } = spawnToolDetached(fakeCmd, ['-p', 'hello world'], {
        cwd: os.tmpdir(),
        logFile,
        env: { ...process.env, FAKE_MODE: 'ok' },
      }));
      assert.equal(typeof pid, 'number');
      assert.ok(pid > 0);

      const deadline = Date.now() + 10_000;
      let content = '';
      while (Date.now() < deadline) {
        if (fs.existsSync(logFile)) {
          content = fs.readFileSync(logFile, 'utf8');
          if (content.includes('OK')) break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.match(content, /OK/);
    } finally {
      await waitForPidExit(pid, 10_000);
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  },
);

test('spawnToolDetached records child exit code to exitCodeFile', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-ai-team-spawn-exit-'));
  const logFile = path.join(tmpDir, 'out.log');
  const exitCodeFile = path.join(tmpDir, 'exit-code');
  let pid = null;
  try {
    ({ pid } = spawnToolDetached(process.execPath, [fakeMjs], {
      cwd: os.tmpdir(),
      logFile,
      exitCodeFile,
      env: { ...process.env, FAKE_MODE: 'crash' },
    }));
    assert.equal(typeof pid, 'number');
    assert.ok(pid > 0);

    const deadline = Date.now() + 10_000;
    let codeText = '';
    while (Date.now() < deadline) {
      if (fs.existsSync(exitCodeFile)) {
        codeText = fs.readFileSync(exitCodeFile, 'utf8').trim();
        if (codeText.length > 0) break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(codeText, '3');
    assert.match(fs.readFileSync(logFile, 'utf8'), /something odd/);
  } finally {
    await waitForPidExit(pid, 10_000);
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
