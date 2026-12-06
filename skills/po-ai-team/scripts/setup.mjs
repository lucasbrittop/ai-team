#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog, tierIndex } from './lib/catalog.mjs';
import { DEFAULT_CLEANUP, TEAM_VERSION, normalizeToolPath } from './lib/team.mjs';
import { detectTools } from './detect.mjs';
import { probeModel } from './probe.mjs';

export function defaultDraftPath(env = process.env) {
  const base = env.PO_AI_TEAM_HOME
    ? env.PO_AI_TEAM_HOME
    : path.join(os.homedir(), '.po-ai-team');
  return path.join(base, 'team.draft.json');
}

export async function runWithConcurrency(items, concurrency, worker) {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runner() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runner()));
  return results;
}

export function buildDraftTeam({ poTool, detected, probed, now = new Date() }) {
  const tools = {};
  for (const item of detected) {
    tools[item.tool] = {
      path: normalizeToolPath(item.path),
      version: item.version ?? null,
      plan: null,
      autonomous_consent: false,
    };
  }

  const sorted = [...probed].sort((a, b) => {
    const tDiff = tierIndex(a.catalogModel.tier) - tierIndex(b.catalogModel.tier);
    if (tDiff !== 0) return tDiff;
    const rDiff = a.catalogModel.rank - b.catalogModel.rank;
    if (rDiff !== 0) return rDiff;
    const aPo = a.catalogModel.tool === poTool ? 1 : 0;
    const bPo = b.catalogModel.tool === poTool ? 1 : 0;
    if (aPo !== bPo) return aPo - bPo;
    return a.catalogModel.tool.localeCompare(b.catalogModel.tool);
  });

  const models = sorted.map(({ catalogModel, probeResult }) => ({
    tool: catalogModel.tool,
    id: catalogModel.id,
    variant: catalogModel.default_variant,
    tier: catalogModel.tier,
    status: probeResult.status,
    reason: probeResult.reason ?? null,
    checked: probeResult.checked,
    quota_until: null,
    po_quota: catalogModel.tool === poTool,
  }));

  return {
    version: TEAM_VERSION,
    updated: now.toISOString(),
    po: { tool: poTool },
    allow_po_model_autonomous: false,
    cleanup: DEFAULT_CLEANUP,
    tools,
    models,
  };
}

export function formatSummaryTable(models) {
  if (!Array.isArray(models) || models.length === 0) {
    return 'No active models probed.';
  }

  const rows = models.map((m) => ({
    tier: m.tier,
    model: `${m.tool}:${m.id}`,
    status: m.status,
    reason: m.reason || '-',
  }));

  const headers = { tier: 'TIER', model: 'MODEL', status: 'STATUS', reason: 'REASON' };
  const wTier = Math.max(headers.tier.length, ...rows.map((r) => r.tier.length));
  const wModel = Math.max(headers.model.length, ...rows.map((r) => r.model.length));
  const wStatus = Math.max(headers.status.length, ...rows.map((r) => r.status.length));

  const formatRow = (r) =>
    `${r.tier.padEnd(wTier)}  ${r.model.padEnd(wModel)}  ${r.status.padEnd(wStatus)}  ${r.reason}`;

  return [formatRow(headers), ...rows.map(formatRow)].join('\n');
}

export async function runSetup({
  poTool,
  outPath,
  concurrency = 4,
  timeoutSec = 180,
  only = null,
  env = process.env,
  catalogDir,
} = {}) {
  const { models: catalogModels } = loadCatalog(catalogDir);
  const detected = await detectTools({ env, catalogDir, only });

  const tasks = [];
  for (const d of detected) {
    const activeModels = catalogModels.filter(
      (m) => m.tool === d.tool && m.status === 'active',
    );
    for (const catalogModel of activeModels) {
      tasks.push({ detectedTool: d, catalogModel });
    }
  }

  const probed = await runWithConcurrency(tasks, concurrency, async ({ detectedTool, catalogModel }) => {
    const probeResult = await probeModel({
      toolId: catalogModel.tool,
      model: catalogModel.default_variant,
      exePath: detectedTool.path,
      timeoutSec,
      env,
      catalogDir,
    });
    return { catalogModel, probeResult };
  });

  const draft = buildDraftTeam({ poTool, detected, probed });
  const resolvedOut = outPath ? path.resolve(outPath) : defaultDraftPath(env);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, JSON.stringify(draft, null, 2) + '\n', 'utf8');

  return { detected, draft, outPath: resolvedOut };
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        if (flags[name] === undefined) {
          flags[name] = next;
        } else if (Array.isArray(flags[name])) {
          flags[name].push(next);
        } else {
          flags[name] = [flags[name], next];
        }
        i += 1;
      } else {
        flags[name] = true;
      }
    }
  }
  return flags;
}

const USAGE =
  'Usage: setup.mjs --po-tool <id> [--out <file>] [--concurrency 4] [--timeout 180] [--only <tool,...>]\n';

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    process.stdout.write(USAGE);
    process.exit(0);
  }

  const poTool = typeof flags['po-tool'] === 'string' ? flags['po-tool'].trim() : '';
  if (!poTool) {
    process.stderr.write(USAGE);
    process.exit(1);
  }

  const concurrency = flags.concurrency !== undefined ? Number(flags.concurrency) : 4;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    process.stderr.write(`Invalid --concurrency value: ${flags.concurrency}\n`);
    process.exit(1);
  }

  const timeoutSec = flags.timeout !== undefined ? Number(flags.timeout) : 180;
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`Invalid --timeout value: ${flags.timeout}\n`);
    process.exit(1);
  }

  const rawOnly = flags.only
    ? Array.isArray(flags.only)
      ? flags.only
      : [flags.only]
    : [];
  const only = rawOnly
    .flatMap((v) => String(v).split(','))
    .map((s) => s.trim())
    .filter(Boolean);

  const outPath = typeof flags.out === 'string' ? flags.out : undefined;

  const { detected, draft, outPath: savedPath } = await runSetup({
    poTool,
    outPath,
    concurrency,
    timeoutSec,
    only: only.length > 0 ? only : null,
  });

  if (detected.length === 0) {
    process.stdout.write('No supported AI coding tools found.\n');
  } else {
    process.stdout.write(formatSummaryTable(draft.models) + '\n');
  }
  process.stdout.write(`\nDraft saved to: ${savedPath}\n`);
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
