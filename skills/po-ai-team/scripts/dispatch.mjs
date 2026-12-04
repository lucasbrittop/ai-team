#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import { spawnToolDetached } from './lib/spawn.mjs';
import { TeamError, readTeam } from './lib/team.mjs';
import { findToolBinary } from './detect.mjs';

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (name === 'continue') {
        flags.continue = true;
        continue;
      }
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

export function buildDispatchPrompt(brief, isContinue = false) {
  let prompt = `Read and execute ${brief} in full. Work autonomously; do not ask questions.`;
  if (isContinue) {
    prompt += ' Continue from the current working tree; do not start over.';
  }
  return prompt;
}

function findTeamModel(team, toolId, model) {
  const models = Array.isArray(team?.models) ? team.models : [];
  return (
    models.find((m) => m.tool === toolId && m.variant === model) ||
    models.find((m) => m.tool === toolId && m.id === model) ||
    null
  );
}

function isQuotaExpired(teamModel, nowMs = Date.now()) {
  if (typeof teamModel.quota_until !== 'string' || teamModel.quota_until.length === 0) {
    return false;
  }
  const untilMs = Date.parse(teamModel.quota_until);
  return !Number.isNaN(untilMs) && untilMs <= nowMs;
}

function main() {
  const flags = parseFlags(process.argv.slice(2));
  const toolId = flags.tool;
  const model = flags.model;
  const brief = flags.brief;
  const jobDir = flags.job;
  const isContinue = Boolean(flags.continue);
  const cwd = typeof flags.cwd === 'string' ? flags.cwd : process.cwd();

  if (!toolId || !model || !brief || !jobDir) {
    process.stderr.write(
      'Usage: dispatch.mjs --tool <id> --model <variant> --brief <path> --job <dir> [--continue] [--cwd <repo>]\n',
    );
    process.exit(1);
  }

  let team;
  try {
    team = readTeam();
  } catch (err) {
    if (err instanceof TeamError) {
      process.stderr.write(err.message + '\n');
      process.exit(5);
    }
    throw err;
  }

  const { tools } = loadCatalog();
  const tool = tools.find((t) => t.id === toolId);
  if (!tool) {
    process.stderr.write(`Unknown tool "${toolId}"\n`);
    process.exit(1);
  }

  const teamModel = findTeamModel(team, toolId, model);
  if (!teamModel) {
    process.stderr.write(`model "${toolId}:${model}" not in team.json; pick with team.mjs next\n`);
    process.exit(8);
  }
  const modelAvailable =
    teamModel.status === 'available' ||
    (teamModel.status === 'quota' && isQuotaExpired(teamModel));
  if (!modelAvailable) {
    process.stderr.write(
      `model not available in team.json (status: ${teamModel.status}); pick with team.mjs next\n`,
    );
    process.exit(8);
  }

  const toolCfg = team.tools?.[toolId];
  const autonomousConsent = toolCfg?.autonomous_consent === true;

  let mode;
  let modeArgs;
  if (autonomousConsent) {
    mode = 'autonomous';
    modeArgs = Array.isArray(tool.headless.autonomous) ? tool.headless.autonomous : [];
  } else if (Array.isArray(tool.headless.safe)) {
    mode = 'safe';
    modeArgs = tool.headless.safe;
  } else {
    process.stderr.write(`Tool "${toolId}": tool not usable without autonomous consent\n`);
    process.exit(7);
  }

  const exePath = toolCfg?.path || findToolBinary(tool);
  if (!exePath) {
    process.stderr.write(`Executable for tool "${toolId}" not found.\n`);
    process.exit(1);
  }

  const prompt = buildDispatchPrompt(brief, isContinue);
  const baseArgs = (tool.headless.base || []).map((arg) =>
    arg.replace(/\{model\}/g, model).replace(/\{prompt\}/g, prompt),
  );
  const fullArgs = [...baseArgs, ...modeArgs];

  fs.mkdirSync(jobDir, { recursive: true });
  const logFile = path.join(jobDir, 'log.txt');
  const metaFile = path.join(jobDir, 'meta.json');
  const exitCodeFile = path.join(jobDir, 'exit-code');
  try {
    fs.unlinkSync(exitCodeFile);
  } catch {
    // ignore if not present
  }

  const { pid } = spawnToolDetached(exePath, fullArgs, {
    cwd,
    logFile,
    exitCodeFile,
  });

  if (typeof pid !== 'number' || pid <= 0) {
    process.stderr.write(`Failed to launch "${toolId}" (${exePath}).\n`);
    process.exit(1);
  }

  const meta = {
    tool: toolId,
    model,
    pid,
    started: new Date().toISOString(),
    brief,
    mode,
    prompt,
  };
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n', 'utf8');

  process.stdout.write(String(pid) + '\n');
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    main();
  } catch (err) {
    process.stderr.write((err?.message || String(err)) + '\n');
    process.exit(1);
  }
}
