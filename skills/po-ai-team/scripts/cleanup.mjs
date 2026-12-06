#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import { buildDeleteArgs, readJobSessionInfo } from './lib/session.mjs';
import { spawnTool } from './lib/spawn.mjs';
import { readTeam } from './lib/team.mjs';
import { findToolBinary } from './detect.mjs';

const USAGE =
  'Usage:\n' +
  '  cleanup.mjs --list [--cwd <repo>] [--jobs-root <dir>] [--json]\n' +
  '  cleanup.mjs --delete <job-dir>... [--jobs --yes] [--json]\n' +
  '  cleanup.mjs --all-finished [--cwd <repo>] [--jobs-root <dir>] [--jobs --yes] [--json]\n';

function parseArgs(argv) {
  const opts = {
    help: false,
    list: false,
    allFinished: false,
    deleteDirs: [],
    cwd: null,
    jobsRoot: null,
    removeJobs: false,
    yes: false,
    asJson: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--list') {
      opts.list = true;
    } else if (arg === '--all-finished') {
      opts.allFinished = true;
    } else if (arg === '--jobs') {
      opts.removeJobs = true;
    } else if (arg === '--yes' || arg === '-y') {
      opts.yes = true;
    } else if (arg === '--json') {
      opts.asJson = true;
    } else if (arg === '--cwd') {
      opts.cwd = argv[++i] ?? null;
    } else if (arg === '--jobs-root') {
      opts.jobsRoot = argv[++i] ?? null;
    } else if (arg === '--delete') {
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        opts.deleteDirs.push(argv[++i]);
      }
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

export function resolveJobsRoot({ cwd, jobsRoot } = {}) {
  if (jobsRoot) return path.resolve(jobsRoot);
  const base = cwd ? path.resolve(cwd) : process.cwd();
  return path.join(base, '.po-ai-team', 'jobs');
}

export function scanRecordedJobs(jobsRoot, tools) {
  if (!fs.existsSync(jobsRoot)) return [];
  const entries = fs
    .readdirSync(jobsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const toolById = new Map((tools || []).map((t) => [t.id, t]));
  const items = [];

  for (const entry of entries) {
    const info = readJobSessionInfo(path.join(jobsRoot, entry.name));
    if (!info.exists) continue;
    const toolDef = info.tool ? toolById.get(info.tool) : null;
    const supportsDelete = Boolean(
      Array.isArray(toolDef?.session?.delete_args) &&
        toolDef.session.delete_args.some((a) => a.includes('{session}')),
    );
    items.push({
      job: info.job,
      job_dir: info.job_dir,
      tool: info.tool,
      model: info.model,
      session_id: info.session_id,
      status: info.status,
      finished: info.finished,
      session_deleted: info.session_deleted,
      supports_delete: supportsDelete,
    });
  }

  return items;
}

function tryReadTeam() {
  try {
    return readTeam();
  } catch {
    return null;
  }
}

function markSessionDeleted(jobDir, info) {
  const resultPath = path.join(jobDir, 'result.json');
  let base = info.result ? { ...info.result } : {
    status: info.status ?? 'FINISHED',
    tool: info.tool,
    model: info.model,
    session_id: info.session_id,
  };
  base.session_deleted = true;
  fs.writeFileSync(resultPath, JSON.stringify(base, null, 2) + '\n', 'utf8');
}

export async function cleanupJobDirs(jobDirs, { removeJobs = false, env = process.env, catalogDir } = {}) {
  const { tools } = loadCatalog(catalogDir);
  const toolById = new Map(tools.map((t) => [t.id, t]));
  const team = tryReadTeam();
  const deletedKeys = new Set();
  const results = [];

  for (const dir of jobDirs) {
    const absDir = path.resolve(dir);
    const info = readJobSessionInfo(absDir);
    if (!info.exists) {
      results.push({
        job: path.basename(absDir),
        job_dir: absDir,
        tool: null,
        session_id: null,
        action: 'not_found',
        folder_removed: false,
        detail: 'No meta.json or result.json found',
      });
      continue;
    }

    const entry = {
      job: info.job,
      job_dir: absDir,
      tool: info.tool,
      session_id: info.session_id,
      action: 'no_session',
      folder_removed: false,
      detail: null,
    };

    if (!info.session_id) {
      entry.action = 'no_session';
      entry.detail = 'No session_id recorded';
    } else if (info.session_deleted) {
      entry.action = 'already_deleted';
      entry.detail = 'Already marked session_deleted';
    } else {
      const toolDef = info.tool ? toolById.get(info.tool) : null;
      const deleteArgs = buildDeleteArgs(toolDef, info.session_id);
      if (!deleteArgs) {
        entry.action = 'manual';
        entry.detail = `Tool "${info.tool ?? 'unknown'}" has no CLI delete command — clean up manually`;
      } else {
        const key = `${info.tool}:${info.session_id}`;
        if (deletedKeys.has(key)) {
          markSessionDeleted(absDir, info);
          entry.action = 'deleted';
          entry.detail = 'Session already deleted in this run';
        } else {
          const exePath = team?.tools?.[info.tool]?.path || findToolBinary(toolDef, { env });
          if (!exePath) {
            entry.action = 'error';
            entry.detail = `Executable for tool "${info.tool}" not found`;
          } else {
            const res = await spawnTool(exePath, deleteArgs, { timeoutMs: 60_000, env });
            if (!res.timedOut && res.code === 0) {
              deletedKeys.add(key);
              markSessionDeleted(absDir, info);
              entry.action = 'deleted';
            } else {
              entry.action = 'error';
              entry.detail = res.timedOut
                ? 'Delete command timed out'
                : `Exit code ${res.code}: ${res.output.trim().slice(0, 200)}`;
            }
          }
        }
      }
    }

    if (removeJobs && entry.action !== 'error') {
      fs.rmSync(absDir, { recursive: true, force: true });
      entry.folder_removed = true;
    }

    results.push(entry);
  }

  return results;
}

function formatListTable(items) {
  if (items.length === 0) return 'No recorded sessions found.';
  const rows = items.map((item) => ({
    job: item.job,
    tool: item.tool || '-',
    session: item.session_id,
    finished: item.finished || '-',
    delete: item.session_deleted ? 'deleted' : item.supports_delete ? 'yes' : 'manual',
  }));
  const headers = {
    job: 'JOB',
    tool: 'TOOL',
    session: 'SESSION_ID',
    finished: 'FINISHED',
    delete: 'DELETE',
  };
  const wJob = Math.max(headers.job.length, ...rows.map((r) => r.job.length));
  const wTool = Math.max(headers.tool.length, ...rows.map((r) => r.tool.length));
  const wSess = Math.max(headers.session.length, ...rows.map((r) => r.session.length));
  const wFin = Math.max(headers.finished.length, ...rows.map((r) => r.finished.length));
  const fmt = (r) =>
    `${r.job.padEnd(wJob)}  ${r.tool.padEnd(wTool)}  ${r.session.padEnd(wSess)}  ${r.finished.padEnd(wFin)}  ${r.delete}`;
  return [fmt(headers), ...rows.map(fmt)].join('\n');
}

function formatDeleteResults(results) {
  if (results.length === 0) return 'No matching jobs to clean up.';
  return results
    .map((r) => {
      const sid = r.session_id || '-';
      const tool = r.tool || '-';
      const folder = r.folder_removed ? ' [folder removed]' : '';
      const detail = r.detail ? ` (${r.detail})` : '';
      return `${r.job}  ${tool}  ${sid}  ${r.action}${folder}${detail}`;
    })
    .join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE);
    process.exit(0);
  }

  const modeCount =
    (opts.list ? 1 : 0) + (opts.deleteDirs.length > 0 ? 1 : 0) + (opts.allFinished ? 1 : 0);
  if (modeCount !== 1) {
    process.stderr.write(USAGE);
    process.exit(1);
  }

  if (opts.removeJobs && !opts.yes) {
    process.stderr.write('Refusing to remove job folders: --jobs requires --yes.\n');
    process.exit(1);
  }

  const { tools } = loadCatalog();

  if (opts.list) {
    const jobsRoot = resolveJobsRoot({ cwd: opts.cwd, jobsRoot: opts.jobsRoot });
    const items = scanRecordedJobs(jobsRoot, tools).filter((i) => Boolean(i.session_id));
    if (opts.asJson) {
      process.stdout.write(JSON.stringify(items, null, 2) + '\n');
    } else {
      process.stdout.write(formatListTable(items) + '\n');
    }
    process.exit(0);
  }

  let targets = opts.deleteDirs;
  if (opts.allFinished) {
    const jobsRoot = resolveJobsRoot({ cwd: opts.cwd, jobsRoot: opts.jobsRoot });
    targets = scanRecordedJobs(jobsRoot, tools)
      .filter((i) => i.status === 'FINISHED')
      .map((i) => i.job_dir);
  }

  const results = await cleanupJobDirs(targets, { removeJobs: opts.removeJobs });
  if (opts.asJson) {
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  } else {
    process.stdout.write(formatDeleteResults(results) + '\n');
  }

  const hasError = results.some((r) => r.action === 'error');
  process.exit(hasError ? 1 : 0);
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
