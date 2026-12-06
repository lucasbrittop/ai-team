#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './lib/catalog.mjs';
import { spawnTool } from './lib/spawn.mjs';

const ANSI_RE = /\x1B\[[0-9;]*[A-Za-z]/g;

export function stripAnsi(str) {
  return String(str ?? '').replace(ANSI_RE, '');
}

function getEnvValue(env, key) {
  if (Object.prototype.hasOwnProperty.call(env, key)) {
    return env[key];
  }
  if (process.platform === 'win32') {
    const lower = key.toLowerCase();
    for (const k of Object.keys(env)) {
      if (k.toLowerCase() === lower) return env[k];
    }
  }
  return undefined;
}

export function expandEnvPath(rawPath, env = process.env) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') return null;
  let result = rawPath.trim();

  if (result === '~' || result.startsWith('~/') || result.startsWith('~\\')) {
    const home = getEnvValue(env, 'HOME') || getEnvValue(env, 'USERPROFILE') || os.homedir();
    if (!home) return null;
    result = home + result.slice(1);
  }

  let missing = false;
  result = result.replace(/%([^%]+)%/g, (_m, name) => {
    const val = getEnvValue(env, name);
    if (val === undefined || val === '') {
      missing = true;
      return '';
    }
    return val;
  });
  if (missing) return null;

  result = result.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, a, b) => {
    const val = getEnvValue(env, a || b);
    if (val === undefined || val === '') {
      missing = true;
      return '';
    }
    return val;
  });
  if (missing) return null;

  return path.normalize(result);
}

function isRunnableFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function getPlatformKeys(platform = process.platform) {
  if (platform === 'win32') return { binKey: 'win', knownKey: 'win' };
  if (platform === 'darwin') return { binKey: 'posix', knownKey: 'mac' };
  return { binKey: 'posix', knownKey: 'linux' };
}

export function findToolBinary(tool, opts = {}) {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const { binKey, knownKey } = getPlatformKeys(platform);

  const pathVar = getEnvValue(env, 'PATH') ?? '';
  const pathDirs = pathVar
    .split(path.delimiter)
    .map((d) => d.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);

  const pathext =
    platform === 'win32'
      ? (getEnvValue(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .map((e) => e.trim())
          .filter(Boolean)
      : [''];

  const binaries = tool?.binaries?.[binKey] || [];

  for (const dir of pathDirs) {
    for (const bin of binaries) {
      const hasExt = platform === 'win32' && path.extname(bin) !== '';
      const candidates =
        platform === 'win32' && !hasExt
          ? [...pathext.map((ext) => path.join(dir, bin + ext)), path.join(dir, bin)]
          : [path.join(dir, bin)];

      for (const candidate of candidates) {
        if (isRunnableFile(candidate)) {
          return candidate;
        }
      }
    }
  }

  const knownPaths = tool?.known_paths?.[knownKey] || [];
  for (const raw of knownPaths) {
    const expanded = expandEnvPath(raw, env);
    if (expanded && isRunnableFile(expanded)) {
      return expanded;
    }
  }

  return null;
}

export function parseModelsOutput(output, mode) {
  if (!mode) return null;
  const clean = stripAnsi(output);
  const rawLines = clean
    .split(/\r?\n/)
    .map((l) => {
      if (l.includes('\r')) {
        const parts = l.split('\r').map((p) => p.trim()).filter(Boolean);
        return parts[parts.length - 1] ?? '';
      }
      return l.trim();
    })
    .filter(Boolean);

  const seen = new Set();
  const models = [];

  for (const line of rawLines) {
    if (/^[-=─━\s]+$/.test(line)) continue;
    if (line.endsWith('...') || line.endsWith('…')) continue;
    if (line.endsWith(':')) continue;
    let id = null;
    if (mode === 'first_column') {
      const cols = line.split(/\s+/);
      const first = cols[0];
      if (!first) continue;
      if (
        /^(model|id|name|alias)$/i.test(first) &&
        cols.length >= 2 &&
        /^(name|description|tier|status|provider|alias|display|context)/i.test(cols[1])
      ) {
        continue;
      }
      id = first;
    } else if (mode === 'lines') {
      id = line;
    }
    if (id && !seen.has(id)) {
      seen.add(id);
      models.push(id);
    }
  }

  return models.length > 0 ? models : null;
}

function firstCleanLine(output) {
  const lines = stripAnsi(output)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0] ?? null;
}

export async function inspectTool(tool, exePath, env = process.env) {
  let version = null;
  if (Array.isArray(tool.version_args) && tool.version_args.length > 0) {
    const vRes = await spawnTool(exePath, tool.version_args, {
      timeoutMs: 15_000,
      env,
    });
    if (!vRes.timedOut && vRes.code === 0) {
      version = firstCleanLine(vRes.output);
    }
  }

  let models = null;
  if (Array.isArray(tool.list_models_args) && tool.list_models_args.length > 0) {
    const mRes = await spawnTool(exePath, tool.list_models_args, {
      timeoutMs: 60_000,
      env,
    });
    if (!mRes.timedOut && mRes.code === 0) {
      models = parseModelsOutput(mRes.output, tool.list_models_parse || 'lines');
    }
  }

  return {
    tool: tool.id,
    path: exePath,
    version,
    models,
  };
}

export async function detectTools(opts = {}) {
  const env = opts.env ?? process.env;
  const { tools } = loadCatalog(opts.catalogDir);
  const onlySet =
    Array.isArray(opts.only) && opts.only.length > 0 ? new Set(opts.only) : null;

  const found = [];
  for (const tool of tools) {
    if (onlySet && !onlySet.has(tool.id)) continue;
    const exePath = findToolBinary(tool, { env });
    if (exePath) {
      found.push({ tool, exePath });
    }
  }

  return Promise.all(found.map(({ tool, exePath }) => inspectTool(tool, exePath, env)));
}

function formatHuman(results) {
  if (results.length === 0) {
    return 'No supported AI coding tools found.';
  }
  return results
    .map((r) => {
      const ver = r.version || 'unknown version';
      const count = Array.isArray(r.models) ? `${r.models.length} models` : 'models: n/a';
      return `${r.tool}: ${r.path} (${ver}, ${count})`;
    })
    .join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');

  const results = await detectTools();
  if (asJson) {
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  } else {
    process.stdout.write(formatHuman(results) + '\n');
  }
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
