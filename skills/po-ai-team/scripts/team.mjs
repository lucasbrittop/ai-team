#!/usr/bin/env node
import fs from 'node:fs';
import { TIERS } from './lib/catalog.mjs';
import {
  TeamError,
  getCleanupMode,
  normalizeToolPath,
  teamPath,
  readTeam,
  writeTeam,
  validateTeam,
  nextModel,
  markModel,
} from './lib/team.mjs';

function parseFlags(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (name === 'allow-po-quota') {
        flags[name] = true;
      } else if (next !== undefined && !next.startsWith('--')) {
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
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function formatShow(team) {
  const lines = [];
  const poModel = team.po?.model ? ` (${team.po.model})` : '';
  lines.push(`PO: ${team.po?.tool ?? 'unknown'}${poModel}`);
  lines.push(`Cleanup: ${getCleanupMode(team)}`);
  lines.push(`Updated: ${team.updated ?? 'unknown'}`);
  lines.push('');

  const nowMs = Date.now();
  for (const tier of TIERS) {
    lines.push(`[${tier}]`);
    const tierModels = team.models.filter((m) => m.tier === tier);
    if (tierModels.length === 0) {
      lines.push('  (none)');
      continue;
    }
    for (const m of tierModels) {
      const key = `${m.tool}:${m.id}`;
      const tags = [];
      let statusLabel = m.status;
      if (m.status === 'quota' && m.quota_until) {
        const untilMs = Date.parse(m.quota_until);
        if (!Number.isNaN(untilMs) && untilMs <= nowMs) {
          statusLabel = 'available (quota expired)';
        } else {
          tags.push(`until ${m.quota_until}`);
        }
      }
      if (m.po_quota) tags.push('po_quota');
      if (m.reason) tags.push(m.reason);
      const extra = tags.length > 0 ? ` — ${tags.join(', ')}` : '';
      lines.push(`  - ${key} (${m.variant}) [${statusLabel}]${extra}`);
    }
  }
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const { positionals, flags } = parseFlags(args.slice(1));

  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stderr.write(
      'Usage:\n' +
        '  team.mjs next --tier <junior|mid|senior|principal> [--exclude k1,k2] [--allow-po-quota]\n' +
        '  team.mjs mark <tool:id> <available|unavailable|quota|billing|error> [--reason text] [--until ISO]\n' +
        '  team.mjs save --from <file.json>\n' +
        '  team.mjs show\n',
    );
    process.exit(cmd ? 0 : 1);
  }

  try {
    if (cmd === 'show') {
      const team = readTeam();
      process.stdout.write(formatShow(team) + '\n');
      process.exit(0);
    }

    if (cmd === 'next') {
      const tier = flags.tier;
      if (!tier || typeof tier !== 'string') {
        throw new Error('Missing required flag --tier <junior|mid|senior|principal>');
      }
      const rawExclude = flags.exclude
        ? Array.isArray(flags.exclude)
          ? flags.exclude
          : [flags.exclude]
        : [];
      const exclude = rawExclude
        .flatMap((v) => String(v).split(','))
        .map((s) => s.trim())
        .filter(Boolean);
      const allowPoQuota = Boolean(flags['allow-po-quota']);

      const team = readTeam();
      const picked = nextModel(team, { tier, exclude, allowPoQuota });
      if (!picked) {
        process.stdout.write('NONE\n');
        process.exit(6);
      }
      process.stdout.write(JSON.stringify(picked, null, 2) + '\n');
      process.exit(0);
    }

    if (cmd === 'mark') {
      const [key, status] = positionals;
      if (!key || !status) {
        throw new Error(
          'Usage: team.mjs mark <tool:id> <available|unavailable|quota|billing|error> [--reason r] [--until ISO]',
        );
      }
      const team = readTeam();
      const updated = markModel(team, key, {
        status,
        reason: typeof flags.reason === 'string' ? flags.reason : undefined,
        quota_until: typeof flags.until === 'string' ? flags.until : undefined,
      });
      writeTeam(updated);
      const updatedModel = updated.models.find((m) => `${m.tool}:${m.id}` === key);
      process.stdout.write(JSON.stringify(updatedModel, null, 2) + '\n');
      process.exit(0);
    }

    if (cmd === 'save') {
      const fromPath = flags.from;
      if (!fromPath || typeof fromPath !== 'string') {
        throw new Error('Usage: team.mjs save --from <file.json>');
      }
      let raw;
      try {
        raw = fs.readFileSync(fromPath, 'utf8');
      } catch (err) {
        process.stderr.write(`Could not read "${fromPath}": ${err.message}\n`);
        process.exit(5);
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        process.stderr.write(`Invalid JSON in "${fromPath}": ${err.message}\n`);
        process.exit(5);
      }
      const errors = validateTeam(data);
      if (errors.length > 0) {
        process.stderr.write(
          `Invalid team file (${fromPath}):\n${errors.map((e) => `- ${e}`).join('\n')}\n`,
        );
        process.exit(5);
      }

      const normalizedTools = {};
      const pathErrors = [];
      for (const [toolId, cfg] of Object.entries(data.tools)) {
        const rawPath = cfg?.path;
        const normPath = typeof rawPath === 'string' ? normalizeToolPath(rawPath.trim()) : '';
        let existsAsFile = false;
        if (normPath.length > 0) {
          try {
            existsAsFile = fs.statSync(normPath).isFile();
          } catch {
            existsAsFile = false;
          }
        }
        if (!existsAsFile) {
          pathErrors.push(`tool ${toolId}: executable not found at ${normPath || String(rawPath ?? '')}`);
        } else {
          normalizedTools[toolId] = { ...cfg, path: normPath };
        }
      }
      if (pathErrors.length > 0) {
        process.stderr.write(pathErrors.join('\n') + '\n');
        process.exit(5);
      }

      const toSave = { ...data, tools: normalizedTools };
      writeTeam(toSave);
      process.stdout.write(`saved ${teamPath()}\n`);
      process.exit(0);
    }

    throw new Error(`Unknown command "${cmd}". Expected: next, mark, save, or show`);
  } catch (err) {
    if (err instanceof TeamError) {
      process.stderr.write(err.message + '\n');
      process.exit(5);
    }
    process.stderr.write((err?.message || String(err)) + '\n');
    process.exit(1);
  }
}

main();
