import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TIERS = Object.freeze(['junior', 'mid', 'senior', 'principal']);

const VALID_SOURCES = new Set(['cli', 'docs']);
const VALID_STATUSES = new Set(['active', 'deprecated', 'removed']);
const VALID_LIST_PARSERS = new Set(['first_column', 'lines']);
const VALID_ID_SOURCES = new Set(['json_output', 'list_command']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function tierIndex(t) {
  return TIERS.indexOf(t);
}

const DEFAULT_DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../data',
);

export function loadCatalog(dir) {
  const baseDir = dir || process.env.PO_AI_TEAM_CATALOG || DEFAULT_DATA_DIR;
  const toolsRaw = JSON.parse(
    fs.readFileSync(path.join(baseDir, 'tools.json'), 'utf8'),
  );
  const modelsRaw = JSON.parse(
    fs.readFileSync(path.join(baseDir, 'models.json'), 'utf8'),
  );
  const tools = Array.isArray(toolsRaw) ? toolsRaw : toolsRaw?.tools;
  const models = Array.isArray(modelsRaw) ? modelsRaw : modelsRaw?.models;
  return { tools, models };
}

function isStringArray(val) {
  return Array.isArray(val) && val.every((item) => typeof item === 'string');
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

export function validateCatalog(cat) {
  const errors = [];
  if (!cat || typeof cat !== 'object') {
    return ['Catalog must be an object with tools and models arrays'];
  }
  if (!Array.isArray(cat.tools)) {
    errors.push('Catalog.tools must be an array');
  }
  if (!Array.isArray(cat.models)) {
    errors.push('Catalog.models must be an array');
  }
  if (errors.length > 0) return errors;

  const toolIds = new Set();

  for (let i = 0; i < cat.tools.length; i++) {
    const t = cat.tools[i];
    const label = t?.id ? `tool "${t.id}"` : `tools[${i}]`;

    if (!t || typeof t !== 'object') {
      errors.push(`${label}: must be an object`);
      continue;
    }

    for (const field of ['id', 'name', 'vendor', 'docs_url']) {
      if (!isNonEmptyString(t[field])) {
        errors.push(`${label}: missing or invalid "${field}"`);
      }
    }

    if (isNonEmptyString(t.id)) {
      if (toolIds.has(t.id)) {
        errors.push(`${label}: duplicate tool id "${t.id}"`);
      }
      toolIds.add(t.id);
    }

    if (!t.binaries || !isStringArray(t.binaries.win) || !isStringArray(t.binaries.posix)) {
      errors.push(`${label}: binaries must have string arrays "win" and "posix"`);
    }

    if (
      !t.known_paths ||
      !isStringArray(t.known_paths.win) ||
      !isStringArray(t.known_paths.mac) ||
      !isStringArray(t.known_paths.linux)
    ) {
      errors.push(`${label}: known_paths must have string arrays "win", "mac", and "linux"`);
    }

    if (!isStringArray(t.version_args)) {
      errors.push(`${label}: version_args must be an array of strings`);
    }

    if (t.list_models_args !== null && !isStringArray(t.list_models_args)) {
      errors.push(`${label}: list_models_args must be null or string[]`);
    }

    if (t.list_models_parse !== null && !VALID_LIST_PARSERS.has(t.list_models_parse)) {
      errors.push(`${label}: invalid list_models_parse "${t.list_models_parse}"`);
    }

    if (!t.headless || typeof t.headless !== 'object') {
      errors.push(`${label}: missing headless object`);
    } else {
      if (!isStringArray(t.headless.base)) {
        errors.push(`${label}: headless.base must be string[]`);
      } else {
        if (!t.headless.base.includes('{model}')) {
          errors.push(`${label}: headless.base must include "{model}" placeholder`);
        }
        if (!t.headless.base.includes('{prompt}')) {
          errors.push(`${label}: headless.base must include "{prompt}" placeholder`);
        }
      }
      if (!isStringArray(t.headless.autonomous)) {
        errors.push(`${label}: headless.autonomous must be string[]`);
      }
      if (t.headless.safe !== null && !isStringArray(t.headless.safe)) {
        errors.push(`${label}: headless.safe must be null or string[]`);
      }
    }

    for (const patField of ['quota_patterns', 'no_access_patterns', 'login_patterns', 'billing_patterns']) {
      if (!isStringArray(t[patField])) {
        errors.push(`${label}: ${patField} must be string[]`);
      }
    }

    if (t.session !== undefined && t.session !== null) {
      if (typeof t.session !== 'object' || Array.isArray(t.session)) {
        errors.push(`${label}: session must be an object`);
      } else {
        const s = t.session;
        if (s.resume_args !== null && s.resume_args !== undefined) {
          if (!isStringArray(s.resume_args) || !s.resume_args.some((a) => a.includes('{session}'))) {
            errors.push(`${label}: session.resume_args must be null or string[] containing "{session}"`);
          }
        }
        if (s.id_source !== null && !VALID_ID_SOURCES.has(s.id_source)) {
          errors.push(`${label}: invalid session.id_source "${s.id_source}"`);
        }
        if (s.json_args !== undefined && s.json_args !== null && !isStringArray(s.json_args)) {
          errors.push(`${label}: session.json_args must be null or string[]`);
        }
        if (s.list_args !== null && !isStringArray(s.list_args)) {
          errors.push(`${label}: session.list_args must be null or string[]`);
        }
        if (s.delete_args !== null && s.delete_args !== undefined) {
          if (!isStringArray(s.delete_args) || !s.delete_args.some((a) => a.includes('{session}'))) {
            errors.push(`${label}: session.delete_args must be null or string[] containing "{session}"`);
          }
        }
        if (!VALID_SOURCES.has(s.source)) {
          errors.push(`${label}: invalid session.source "${s.source}"`);
        }
      }
    }

    if (!VALID_SOURCES.has(t.source)) {
      errors.push(`${label}: invalid source "${t.source}"`);
    }
    if (typeof t.checked !== 'string' || !ISO_DATE_RE.test(t.checked)) {
      errors.push(`${label}: checked must match YYYY-MM-DD, got "${t.checked}"`);
    }
  }

  const ranksByTool = new Map();
  const modelKeys = new Set();

  for (let i = 0; i < cat.models.length; i++) {
    const m = cat.models[i];
    const label = m?.tool && m?.id ? `model "${m.tool}:${m.id}"` : `models[${i}]`;

    if (!m || typeof m !== 'object') {
      errors.push(`${label}: must be an object`);
      continue;
    }

    if (!isNonEmptyString(m.tool) || !toolIds.has(m.tool)) {
      errors.push(`${label}: unknown tool "${m.tool}"`);
    }

    for (const field of ['id', 'name', 'summary_en', 'summary_pt']) {
      if (!isNonEmptyString(m[field])) {
        errors.push(`${label}: missing or invalid "${field}"`);
      }
    }

    if (isNonEmptyString(m.tool) && isNonEmptyString(m.id)) {
      const key = `${m.tool}:${m.id}`;
      if (modelKeys.has(key)) {
        errors.push(`${label}: duplicate model key "${key}"`);
      }
      modelKeys.add(key);
    }

    if (!TIERS.includes(m.tier)) {
      errors.push(`${label}: invalid tier "${m.tier}" (expected one of ${TIERS.join(', ')})`);
    }

    if (!Number.isInteger(m.rank) || m.rank < 1) {
      errors.push(`${label}: rank must be a positive integer, got "${m.rank}"`);
    } else if (isNonEmptyString(m.tool)) {
      if (!ranksByTool.has(m.tool)) ranksByTool.set(m.tool, new Set());
      const toolRanks = ranksByTool.get(m.tool);
      if (toolRanks.has(m.rank)) {
        errors.push(`${label}: duplicate rank ${m.rank} for tool "${m.tool}"`);
      }
      toolRanks.add(m.rank);
    }

    if (!isStringArray(m.variants) || m.variants.length === 0) {
      errors.push(`${label}: variants must be a non-empty string[]`);
    } else if (!m.variants.includes(m.default_variant)) {
      errors.push(`${label}: default_variant "${m.default_variant}" not in variants`);
    }

    if (!VALID_STATUSES.has(m.status)) {
      errors.push(`${label}: invalid status "${m.status}"`);
    }

    if (m.status_date !== null && (typeof m.status_date !== 'string' || !ISO_DATE_RE.test(m.status_date))) {
      errors.push(`${label}: status_date must be null or YYYY-MM-DD, got "${m.status_date}"`);
    }

    if (!VALID_SOURCES.has(m.source)) {
      errors.push(`${label}: invalid source "${m.source}"`);
    }
    if (typeof m.checked !== 'string' || !ISO_DATE_RE.test(m.checked)) {
      errors.push(`${label}: checked must match YYYY-MM-DD, got "${m.checked}"`);
    }
  }

  return errors;
}
