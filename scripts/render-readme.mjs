import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../skills/po-ai-team/scripts/lib/catalog.mjs';

const START_MARKER = '<!-- models:start -->';
const END_MARKER = '<!-- models:end -->';

function escapePipe(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function maxCheckedDate(catalog) {
  const dates = [];
  for (const m of catalog.models ?? []) {
    if (typeof m.checked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.checked)) {
      dates.push(m.checked);
    }
  }
  for (const t of catalog.tools ?? []) {
    if (typeof t.checked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.checked)) {
      dates.push(t.checked);
    }
  }
  dates.sort();
  return dates.length > 0 ? dates[dates.length - 1] : 'unknown';
}

export function renderTables(catalog, lang = 'en') {
  const isPt = lang === 'pt';
  const updated = maxCheckedDate(catalog);
  const lines = [];

  if (isPt) {
    lines.push(
      `*Atualizado em ${updated} — ✅ CLI = conferido rodando a CLI · 📄 docs = da documentação oficial.*`,
    );
  } else {
    lines.push(
      `*Updated ${updated} — ✅ CLI = verified by running the CLI · 📄 docs = from official documentation.*`,
    );
  }

  for (const tool of catalog.tools ?? []) {
    const models = (catalog.models ?? [])
      .filter((m) => m.tool === tool.id && m.status !== 'removed')
      .sort((a, b) => a.rank - b.rank);

    lines.push('');
    lines.push(`### ${tool.name} — ${tool.vendor}`);
    lines.push('');
    if (isPt) {
      lines.push(
        `[Manual da ferramenta](skills/po-ai-team/providers/${tool.id}.md) · [Documentação oficial](${tool.docs_url})`,
      );
    } else {
      lines.push(
        `[Provider manual](skills/po-ai-team/providers/${tool.id}.md) · [Official docs](${tool.docs_url})`,
      );
    }
    lines.push('');

    if (isPt) {
      lines.push('| Modelo | Nível | Pra que serve | Conferido |');
    } else {
      lines.push("| Model | Tier | What it's good at | Checked |");
    }
    lines.push('|---|---|---|---|');

    for (const m of models) {
      const deprecatedTag =
        m.status === 'deprecated' ? (isPt ? ' *(descontinuado)*' : ' *(deprecated)*') : '';
      const modelCell = `**${escapePipe(m.name)}** (\`${escapePipe(m.id)}\`)${deprecatedTag}`;
      const tierCell = `\`${escapePipe(m.tier)}\``;
      const summaryCell = escapePipe(isPt ? m.summary_pt : m.summary_en);
      const badge = m.source === 'cli' ? '✅ CLI' : '📄 docs';
      const checkedCell = `${badge} (${m.checked})`;
      lines.push(`| ${modelCell} | ${tierCell} | ${summaryCell} | ${checkedCell} |`);
    }
  }

  return lines.join('\n');
}

export function replaceBetweenMarkers(content, rendered) {
  const startIdx = content.indexOf(START_MARKER);
  const endIdx = content.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Missing or malformed markers (${START_MARKER} ... ${END_MARKER})`);
  }

  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const normalizedRendered = rendered.replace(/\r?\n/g, eol);
  const before = content.slice(0, startIdx + START_MARKER.length);
  const after = content.slice(endIdx);
  return `${before}${eol}${normalizedRendered}${eol}${after}`;
}

export function renderReadmeFiles({ rootDir, check = false, catalog } = {}) {
  const targetDir = rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const cat = catalog || loadCatalog();
  const targets = [
    { file: 'README.md', lang: 'en' },
    { file: 'README.pt-BR.md', lang: 'pt' },
  ];

  const changed = [];
  for (const { file, lang } of targets) {
    const fullPath = path.join(targetDir, file);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File not found: ${fullPath}`);
    }
    const existing = fs.readFileSync(fullPath, 'utf8');
    const rendered = renderTables(cat, lang);
    const updated = replaceBetweenMarkers(existing, rendered);

    if (existing !== updated) {
      changed.push(file);
      if (!check) {
        fs.writeFileSync(fullPath, updated, 'utf8');
      }
    }
  }

  return { changed };
}

function parseArgs(argv) {
  let check = false;
  let rootDir = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--cwd') {
      rootDir = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { check, rootDir };
}

function main() {
  try {
    const { check, rootDir } = parseArgs(process.argv.slice(2));
    const { changed } = renderReadmeFiles({ rootDir, check });
    if (check) {
      if (changed.length > 0) {
        console.error(
          `README model tables are out of date (${changed.join(', ')}). Run "npm run readme".`,
        );
        process.exit(1);
      }
      console.log('README model tables are up to date.');
      return;
    }
    if (changed.length > 0) {
      console.log(`Updated model tables in: ${changed.join(', ')}`);
    } else {
      console.log('README model tables already up to date.');
    }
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
