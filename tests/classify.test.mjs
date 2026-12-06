import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../skills/po-ai-team/scripts/lib/catalog.mjs';
import { classifyOutput } from '../skills/po-ai-team/scripts/lib/classify.mjs';

const { tools } = loadCatalog();
const agy = tools.find((t) => t.id === 'agy');

test('classifyOutput detects quota errors', () => {
  assert.equal(classifyOutput(agy, 'Error 429 RESOURCE_EXHAUSTED', 1), 'quota');
  assert.equal(classifyOutput(agy, 'resource_exhausted: try again tomorrow', 1), 'quota');
});

test('classifyOutput detects no_access errors and prioritizes them over quota', () => {
  assert.equal(
    classifyOutput(agy, '403 PERMISSION_DENIED model not available for your plan', 1),
    'no_access',
  );
  assert.equal(
    classifyOutput(agy, '403 not available for your plan (429)', 1),
    'no_access',
  );
});

test('classifyOutput detects needs_login errors', () => {
  assert.equal(classifyOutput(agy, '401 UNAUTHENTICATED: please login', 1), 'needs_login');
});

test('classifyOutput returns ok on exit 0 with no error patterns and error otherwise', () => {
  assert.equal(classifyOutput(agy, 'all good', 0), 'ok');
  assert.equal(classifyOutput(agy, 'boom', 1), 'error');
  assert.equal(classifyOutput(agy, 'boom', null), 'error');
});

test('classifyOutput detects billing errors with priority no_access > billing > quota > needs_login', () => {
  const claude = tools.find((t) => t.id === 'claude');
  assert.equal(classifyOutput(claude, 'Credit balance is too low', 1), 'billing');
  assert.equal(classifyOutput(agy, 'HTTP 402 Payment Required', 1), 'billing');
  assert.equal(classifyOutput(agy, 'Insufficient credit for request', 1), 'billing');
  // Priority: billing > quota > needs_login
  assert.equal(
    classifyOutput(agy, '429 quota exceeded — credit balance is too low (401)', 1),
    'billing',
  );
  // Priority: no_access > billing
  assert.equal(
    classifyOutput(agy, '403 PERMISSION_DENIED credit balance is too low', 1),
    'no_access',
  );
});

test('narrowed quota and billing patterns do not false-positive on plain words', () => {
  const prose = 'Summary: implemented quota and billing handling and updated tests.';
  for (const tool of tools) {
    assert.equal(classifyOutput(tool, prose, 0), 'ok', `${tool.id} should return ok on prose + exit 0`);
    assert.equal(
      classifyOutput(tool, prose, 1),
      'error',
      `${tool.id} should return error (not quota/billing) on prose + exit 1`,
    );
  }
  assert.equal(classifyOutput(agy, 'quota exceeded for today', 1), 'quota');
  assert.equal(classifyOutput(agy, 'rate limit exceeded', 1), 'quota');
  assert.equal(classifyOutput(agy, 'usage limit reached', 1), 'quota');
  assert.equal(classifyOutput(agy, 'Error 429 RESOURCE_EXHAUSTED', 1), 'quota');
});
