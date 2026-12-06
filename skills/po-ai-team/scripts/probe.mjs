#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import { classifyOutput } from './lib/classify.mjs';
import { spawnTool } from './lib/spawn.mjs';
import { findToolBinary, stripAnsi } from './detect.mjs';

export const PROBE_PROMPT =
  'Reply with only the word OK. Do not read, create or edit any file.';

export function buildProbeArgs(tool, model) {
  const base = (tool?.headless?.base || []).map((arg) =>
    arg.replace(/\{model\}/g, model).replace(/\{prompt\}/g, PROBE_PROMPT),
  );
  const safe = Array.isArray(tool?.headless?.safe) ? tool.headless.safe : [];
  return [...base, ...safe];
}

function extractReason(output, fallback) {
  const lines = stripAnsi(output)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return fallback;
  const line = lines[0];
  return line.length > 200 ? line.slice(0, 200) : line;
}

export async function probeModel({
  toolId,
  model,
  exePath,
  timeoutSec = 120,
  env = process.env,
  catalogDir,
}) {
  const { tools } = loadCatalog(catalogDir);
  const tool = tools.find((t) => t.id === toolId);
  if (!tool) {
    throw new Error(`Unknown tool "${toolId}"`);
  }

  const resolvedExe = exePath || findToolBinary(tool, { env });
  const checked = new Date().toISOString().slice(0, 10);

  if (!resolvedExe) {
    return {
      tool: toolId,
      model,
      status: 'error',
      reason: 'binary_not_found',
      checked,
    };
  }

  const args = buildProbeArgs(tool, model);
  const res = await spawnTool(resolvedExe, args, {
    timeoutMs: timeoutSec * 1000,
    env,
  });

  if (res.timedOut) {
    return {
      tool: toolId,
      model,
      status: 'error',
      reason: 'timeout',
      checked,
    };
  }

  const kind = classifyOutput(tool, res.output, res.code);
  switch (kind) {
    case 'ok':
      return { tool: toolId, model, status: 'available', reason: null, checked };
    case 'no_access':
      return {
        tool: toolId,
        model,
        status: 'unavailable',
        reason: extractReason(res.output, 'no_access'),
        checked,
      };
    case 'billing':
      return {
        tool: toolId,
        model,
        status: 'billing',
        reason: extractReason(res.output, 'billing'),
        checked,
      };
    case 'quota':
      return {
        tool: toolId,
        model,
        status: 'quota',
        reason: extractReason(res.output, 'quota'),
        checked,
      };
    case 'needs_login':
      return {
        tool: toolId,
        model,
        status: 'error',
        reason: 'needs_login',
        checked,
      };
    default:
      return {
        tool: toolId,
        model,
        status: 'error',
        reason: extractReason(res.output, `exit code ${res.code}`),
        checked,
      };
  }
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[name] = next;
        i += 1;
      } else {
        flags[name] = true;
      }
    }
  }
  return flags;
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const toolId = flags.tool;
  const model = flags.model;

  if (!toolId || !model) {
    process.stderr.write(
      'Usage: probe.mjs --tool <id> --model <variant> [--path <exe>] [--timeout 120]\n',
    );
    process.exit(1);
  }

  const timeoutSec = flags.timeout !== undefined ? Number(flags.timeout) : 120;
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`Invalid --timeout value: ${flags.timeout}\n`);
    process.exit(1);
  }

  const result = await probeModel({
    toolId,
    model,
    exePath: typeof flags.path === 'string' ? flags.path : undefined,
    timeoutSec,
  });

  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((err) => {
    process.stderr.write((err?.message || String(err)) + '\n');
    process.exit(1);
  });
}
