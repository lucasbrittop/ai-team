import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TIERS, tierIndex } from './catalog.mjs';

export const TEAM_VERSION = 1;
export const DEFAULT_CLEANUP = 'ask';
export const VALID_CLEANUP_MODES = Object.freeze(['auto', 'ask', 'never']);
const VALID_STATUSES = new Set(['available', 'unavailable', 'quota', 'billing', 'error']);

export function getCleanupMode(team) {
  return VALID_CLEANUP_MODES.includes(team?.cleanup) ? team.cleanup : DEFAULT_CLEANUP;
}

export class TeamError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TeamError';
    this.code = code;
  }
}

export function normalizeToolPath(rawPath) {
  if (typeof rawPath !== 'string') return rawPath;
  return rawPath.replace(/\\/g, '/');
}

export function teamPath() {
  const base = process.env.PO_AI_TEAM_HOME
    ? process.env.PO_AI_TEAM_HOME
    : path.join(os.homedir(), '.po-ai-team');
  return path.join(base, 'team.json');
}

export function readTeam() {
  const filePath = teamPath();
  if (!fs.existsSync(filePath)) {
    throw new TeamError(
      'missing',
      `Team file not found (${filePath}). Please run setup first (/po-ai-team:setup).`,
    );
  }

  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new TeamError(
      'corrupt',
      `Could not read team file (${filePath}): ${err.message}. Please run setup again.`,
    );
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new TeamError(
      'corrupt',
      `Team file (${filePath}) contains invalid JSON. Please run setup again to rebuild it.`,
    );
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TeamError(
      'corrupt',
      `Team file (${filePath}) has invalid structure. Please run setup again.`,
    );
  }

  if (typeof data.version !== 'number') {
    throw new TeamError(
      'corrupt',
      `Team file (${filePath}) is missing a valid version field. Please run setup again.`,
    );
  }

  if (data.version !== TEAM_VERSION) {
    throw new TeamError(
      'old_version',
      `Team file (${filePath}) uses unsupported version ${data.version} (expected ${TEAM_VERSION}). Please run setup to update it.`,
    );
  }

  if (!Array.isArray(data.models) || !data.tools || typeof data.tools !== 'object') {
    throw new TeamError(
      'corrupt',
      `Team file (${filePath}) is missing tools or models. Please run setup again.`,
    );
  }

  return data;
}

export function writeTeam(team) {
  const filePath = teamPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(team, null, 2) + '\n', 'utf8');
}

export function validateTeam(team) {
  const errors = [];
  if (!team || typeof team !== 'object' || Array.isArray(team)) {
    return ['team must be a JSON object'];
  }

  if (team.version !== TEAM_VERSION) {
    errors.push(`version must be ${TEAM_VERSION} (got ${JSON.stringify(team.version)})`);
  }

  const hasValidTools = Boolean(
    team.tools && typeof team.tools === 'object' && !Array.isArray(team.tools),
  );
  if (!hasValidTools) {
    errors.push('tools must be an object');
  } else {
    for (const [toolId, cfg] of Object.entries(team.tools)) {
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
        errors.push(`tools.${toolId} must be an object`);
        continue;
      }
      if (cfg.autonomous_consent !== undefined && typeof cfg.autonomous_consent !== 'boolean') {
        errors.push(`tools.${toolId}.autonomous_consent must be a boolean`);
      }
    }
  }

  if (team.po !== undefined) {
    if (!team.po || typeof team.po !== 'object' || Array.isArray(team.po)) {
      errors.push('po must be an object');
    } else if (typeof team.po.tool !== 'string' || team.po.tool.trim().length === 0) {
      errors.push('po.tool must be a non-empty string');
    }
  }

  if (
    team.allow_po_model_autonomous !== undefined &&
    typeof team.allow_po_model_autonomous !== 'boolean'
  ) {
    errors.push('allow_po_model_autonomous must be a boolean');
  }

  if (team.cleanup !== undefined && !VALID_CLEANUP_MODES.includes(team.cleanup)) {
    errors.push(
      `cleanup must be one of ${VALID_CLEANUP_MODES.join(', ')} (got ${JSON.stringify(team.cleanup)})`,
    );
  }

  if (!Array.isArray(team.models)) {
    errors.push('models must be an array');
    return errors;
  }

  team.models.forEach((model, idx) => {
    const prefix = `models[${idx}]`;
    if (!model || typeof model !== 'object' || Array.isArray(model)) {
      errors.push(`${prefix} must be an object`);
      return;
    }

    const hasTool = typeof model.tool === 'string' && model.tool.trim().length > 0;
    if (!hasTool) {
      errors.push(`${prefix}.tool must be a non-empty string`);
    } else if (hasValidTools && !Object.prototype.hasOwnProperty.call(team.tools, model.tool)) {
      errors.push(`${prefix}.tool "${model.tool}" is not present in tools`);
    }

    if (typeof model.id !== 'string' || model.id.trim().length === 0) {
      errors.push(`${prefix}.id must be a non-empty string`);
    }

    if (typeof model.variant !== 'string' || model.variant.trim().length === 0) {
      errors.push(`${prefix}.variant must be a non-empty string`);
    }

    if (typeof model.tier !== 'string' || !TIERS.includes(model.tier)) {
      errors.push(
        `${prefix}.tier must be one of ${TIERS.join(', ')} (got ${JSON.stringify(model.tier)})`,
      );
    }

    if (typeof model.status !== 'string' || !VALID_STATUSES.has(model.status)) {
      errors.push(
        `${prefix}.status must be one of ${[...VALID_STATUSES].join(', ')} (got ${JSON.stringify(model.status)})`,
      );
    }

    if (typeof model.po_quota !== 'boolean') {
      errors.push(`${prefix}.po_quota must be a boolean`);
    }

    if (
      model.quota_until !== undefined &&
      model.quota_until !== null &&
      typeof model.quota_until !== 'string'
    ) {
      errors.push(`${prefix}.quota_until must be a string or null`);
    }
  });

  return errors;
}

function isModelEligible(model, { excludeSet, allowPoQuota, nowMs }) {
  const key = `${model.tool}:${model.id}`;
  if (excludeSet.has(key)) return false;
  if (model.po_quota && !allowPoQuota) return false;
  if (model.status === 'unavailable' || model.status === 'billing' || model.status === 'error') {
    return false;
  }
  if (model.status === 'available') return true;
  if (model.status === 'quota') {
    if (typeof model.quota_until === 'string' && model.quota_until.length > 0) {
      const untilMs = Date.parse(model.quota_until);
      if (!Number.isNaN(untilMs) && untilMs <= nowMs) {
        return true;
      }
    }
    return false;
  }
  return false;
}

export function nextModel(team, opts = {}) {
  const { tier, exclude = [], allowPoQuota = false, now = new Date() } = opts;
  const startIdx = tierIndex(tier);
  if (startIdx < 0) {
    throw new Error(`Invalid tier "${tier}". Expected one of: ${TIERS.join(', ')}`);
  }

  const excludeSet = new Set(exclude);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now));
  const models = Array.isArray(team?.models) ? team.models : [];

  for (let idx = startIdx; idx < TIERS.length; idx++) {
    const candidateTier = TIERS[idx];
    for (const model of models) {
      if (model.tier !== candidateTier) continue;
      if (isModelEligible(model, { excludeSet, allowPoQuota, nowMs })) {
        return model;
      }
    }
  }

  return null;
}

export function markModel(team, key, opts = {}) {
  const { status, reason, quota_until } = opts;
  if (!VALID_STATUSES.has(status)) {
    throw new Error(
      `Invalid status "${status}". Expected one of: ${[...VALID_STATUSES].join(', ')}`,
    );
  }

  const models = Array.isArray(team?.models) ? team.models : [];
  let found = false;
  const today = new Date().toISOString().slice(0, 10);

  const updatedModels = models.map((model) => {
    if (`${model.tool}:${model.id}` !== key) return model;
    found = true;
    const nextReason =
      reason !== undefined ? reason : status === 'available' ? null : (model.reason ?? null);
    const nextUntil =
      quota_until !== undefined
        ? quota_until
        : status !== 'quota'
          ? null
          : (model.quota_until ?? null);
    return {
      ...model,
      status,
      reason: nextReason,
      quota_until: nextUntil,
      checked: today,
    };
  });

  if (!found) {
    throw new Error(`Model "${key}" not found in team.json`);
  }

  return {
    ...team,
    updated: new Date().toISOString(),
    models: updatedModels,
  };
}
