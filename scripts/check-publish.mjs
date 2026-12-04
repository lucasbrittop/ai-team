import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderReadmeFiles } from './render-readme.mjs';

const PRIVACY_RULES = [
  {
    name: 'Windows user path',
    regex: /[A-Za-z]:\\+Users\\+[^\\\r\n%]+/g,
  },
  {
    name: 'macOS user path',
    regex: /\/Users\/[a-z]/g,
  },
  {
    name: 'Linux user path',
    regex: /\/home\/[a-z]/g,
  },
  {
    name: 'e-mail address',
    regex: /\S+\x40\S+\.\S+/g,
    allow: (match) => /noreply\x40/i.test(match),
  },
];

export function scanText(relPath, content) {
  const problems = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of PRIVACY_RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(line)) !== null) {
        const hit = match[0];
        if (rule.allow && rule.allow(hit)) continue;
        problems.push(`${relPath}:${i + 1}: disallowed ${rule.name} (${hit})`);
      }
    }
  }

  return problems;
}

function listTrackedFiles(rootDir) {
  const raw = execFileSync('git', ['ls-files', '-z'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return raw.split('\0').filter(Boolean);
}

function checkVersions(rootDir) {
  const problems = [];
  const pluginPath = path.join(rootDir, '.claude-plugin', 'plugin.json');
  const marketplacePath = path.join(rootDir, '.claude-plugin', 'marketplace.json');

  let plugin;
  let marketplace;
  try {
    plugin = JSON.parse(fs.readFileSync(pluginPath, 'utf8'));
  } catch (err) {
    return [`.claude-plugin/plugin.json: failed to read (${err.message})`];
  }
  try {
    marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  } catch (err) {
    return [`.claude-plugin/marketplace.json: failed to read (${err.message})`];
  }

  if (typeof plugin.version !== 'string' || !plugin.version.trim()) {
    problems.push('.claude-plugin/plugin.json: missing or empty version');
    return problems;
  }

  if (!Array.isArray(marketplace.plugins) || marketplace.plugins.length === 0) {
    problems.push('.claude-plugin/marketplace.json: plugins must be a non-empty array');
    return problems;
  }

  for (const entry of marketplace.plugins) {
    if (entry.version !== plugin.version) {
      problems.push(
        `Manifest version mismatch: plugin.json has "${plugin.version}" but marketplace.json plugin "${entry.name}" has "${entry.version}"`,
      );
    }
  }

  return problems;
}

export function checkPublish({ rootDir } = {}) {
  const targetDir = rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = [];

  const trackedFiles = listTrackedFiles(targetDir);
  for (const relPath of trackedFiles) {
    const fullPath = path.join(targetDir, relPath);
    if (!fs.existsSync(fullPath)) continue;
    const buf = fs.readFileSync(fullPath);
    if (buf.includes(0)) continue; // skip binary files
    problems.push(...scanText(relPath, buf.toString('utf8')));
  }

  try {
    const { changed } = renderReadmeFiles({ rootDir: targetDir, check: true });
    if (changed.length > 0) {
      problems.push(
        `README model tables are out of date (${changed.join(', ')}); run "npm run readme"`,
      );
    }
  } catch (err) {
    problems.push(`README check failed: ${err.message}`);
  }

  problems.push(...checkVersions(targetDir));

  return { problems, scannedCount: trackedFiles.length };
}

function parseArgs(argv) {
  let rootDir = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--cwd') {
      rootDir = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { rootDir };
}

function main() {
  try {
    const { rootDir } = parseArgs(process.argv.slice(2));
    const { problems, scannedCount } = checkPublish({ rootDir });
    if (problems.length > 0) {
      console.error(`Publish check failed with ${problems.length} problem(s):`);
      for (const p of problems) {
        console.error(`  - ${p}`);
      }
      process.exit(1);
    }
    console.log(`Publish checks passed (${scannedCount} tracked files scanned).`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
