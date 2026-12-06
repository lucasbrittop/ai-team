#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import {
  buildJsonOutputArgs,
  buildResumeArgs,
  readJobSessionInfo,
} from './lib/session.mjs';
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

export function archivePreviousAttempt(jobDir) {
  const triggerFiles = ['result.json', 'exit-code', 'meta.json'];
  const hasPrevious = triggerFiles.some((name) => fs.existsSync(path.join(jobDir, name)));
  if (!hasPrevious) return null;

  let n = 1;
  while (fs.existsSync(path.join(jobDir, `attempt-${n}`))) {
    n += 1;
  }
  const attemptName = `attempt-${n}`;
  const attemptDir = path.join(jobDir, attemptName);
  fs.mkdirSync(attemptDir, { recursive: true });

  for (const name of ['result.json', 'exit-code', 'meta.json', 'log.txt']) {
    const src = path.join(jobDir, name);
    if (fs.existsSync(src)) {
      fs.renameSync(src, path.join(attemptDir, name));
    }
  }
  return attemptName;
}

function main() {
  const flags = parseFlags(process.argv.slice(2));
  const toolId = flags.tool;
  const model = flags.model;
  const brief = flags.brief;
  const jobDir = flags.job;
  const isContinue = Boolean(flags.continue);
  const resumeFrom = typeof flags['resume-from'] === 'string' ? flags['resume-from'] : null;
  const cwd = typeof flags.cwd === 'string' ? flags.cwd : process.cwd();

  if (!toolId || !model || !brief || !jobDir) {
    process.stderr.write(
      'Usage: dispatch.mjs --tool <id> --model <variant> --brief <path> --job <dir> [--continue] [--resume-from <prev-job-dir>] [--cwd <repo>]\n',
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
  const jsonArgs = buildJsonOutputArgs(tool);

  let resumedSessionId = null;
  let resumedFromPath = null;
  let coreArgs = baseArgs;

  if (resumeFrom) {
    const prev = readJobSessionInfo(resumeFrom);
    if (!prev.exists) {
      process.stderr.write(
        `Cannot resume from "${resumeFrom}": no meta.json or result.json found.\n`,
      );
      process.exit(11);
    }
    if (prev.tool !== toolId) {
      process.stderr.write(
        `Cannot resume from "${resumeFrom}": previous job used tool "${prev.tool}", but --tool is "${toolId}".\n`,
      );
      process.exit(11);
    }
    if (prev.model !== model) {
      process.stderr.write(
        `Cannot resume from "${resumeFrom}": previous job used model "${prev.model}", but --model is "${model}".\n`,
      );
      process.exit(11);
    }
    if (!prev.session_id) {
      process.stderr.write(
        `Cannot resume from "${resumeFrom}": no session_id recorded in previous job.\n`,
      );
      process.exit(11);
    }
    const builtResume = buildResumeArgs(tool, {
      baseArgs,
      model,
      prompt,
      sessionId: prev.session_id,
    });
    if (!builtResume) {
      process.stderr.write(
        `Cannot resume with tool "${toolId}": tool has no session.resume_args configured.\n`,
      );
      process.exit(11);
    }
    coreArgs = builtResume;
    resumedSessionId = prev.session_id;
    resumedFromPath = prev.job_dir;
  }

  const fullArgs = [...coreArgs, ...modeArgs, ...jsonArgs];

  const absJobDir = path.resolve(jobDir);
  fs.mkdirSync(absJobDir, { recursive: true });
  const archived = archivePreviousAttempt(absJobDir);
  if (archived) {
    process.stderr.write(`archived previous attempt to ${archived}\n`);
  }

  const logFile = path.join(absJobDir, 'log.txt');
  const metaFile = path.join(absJobDir, 'meta.json');
  const exitCodeFile = path.join(absJobDir, 'exit-code');
  try {
    fs.unlinkSync(exitCodeFile);
  } catch {
    // ignore if not present
  }

  const started = new Date().toISOString();
  const metaBase = {
    tool: toolId,
    model,
    started,
    brief,
    mode,
    prompt,
    ...(resumedSessionId ? { session_id: resumedSessionId } : {}),
    ...(resumedFromPath ? { resumed_from: resumedFromPath } : {}),
  };

  const captureSessionId = !resumedSessionId && tool.session?.id_source === 'json_output';
  const { pid } = spawnToolDetached(exePath, fullArgs, {
    cwd,
    logFile,
    exitCodeFile,
    metaFile,
    metaBase,
    captureSessionId,
  });

  if (typeof pid !== 'number' || pid <= 0) {
    process.stderr.write(`Failed to launch "${toolId}" (${exePath}).\n`);
    process.exit(1);
  }

  // If the fast detached child already wrote session_id into meta.json, preserve it.
  let existingSessionId = resumedSessionId;
  if (!existingSessionId && fs.existsSync(metaFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (typeof existing?.session_id === 'string' && existing.session_id.trim()) {
        existingSessionId = existing.session_id.trim();
      }
    } catch {
      // ignore
    }
  }

  const meta = {
    tool: toolId,
    model,
    pid,
    started,
    brief,
    mode,
    prompt,
    ...(existingSessionId ? { session_id: existingSessionId } : {}),
    ...(resumedFromPath ? { resumed_from: resumedFromPath } : {}),
  };
  const tmpMeta = `${metaFile}.tmp.${process.pid}`;
  fs.writeFileSync(tmpMeta, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpMeta, metaFile);

  process.stdout.write(`pid=${pid}\njob=${absJobDir}\nlog=${logFile}\n`);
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
