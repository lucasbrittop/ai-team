import fs from 'node:fs';
import path from 'node:path';

export const SESSION_ID_FIELDS = Object.freeze([
  'conversation_id',
  'session_id',
  'sessionId',
  'sessionID',
  'thread_id',
]);

function isValidSessionId(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > 256) return false;
  if (/[\s\r\n]/.test(trimmed)) return false;
  if (trimmed.startsWith('-')) return false;
  return true;
}

function pickSessionIdFromObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  for (const field of SESSION_ID_FIELDS) {
    if (isValidSessionId(obj[field])) {
      return obj[field].trim();
    }
  }
  if (obj.session && typeof obj.session === 'object' && isValidSessionId(obj.session.id)) {
    return obj.session.id.trim();
  }
  if (obj.data && typeof obj.data === 'object') {
    for (const field of SESSION_ID_FIELDS) {
      if (isValidSessionId(obj.data[field])) {
        return obj.data[field].trim();
      }
    }
  }
  return null;
}

export function extractSessionIdFromLog(logText) {
  const raw = String(logText ?? '').trim();
  if (!raw) return null;

  // 1. Direct JSON object (single-line or pretty-printed)
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      const id = pickSessionIdFromObject(parsed);
      if (id) return id;
    } catch {
      // fall through to line-by-line parsing
    }
  }

  // 2. JSONL / NDJSON lines (check from last to first for final result, also catches first-line thread.started)
  const lines = raw.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith('{') || !line.endsWith('}')) continue;
    try {
      const parsed = JSON.parse(line);
      const id = pickSessionIdFromObject(parsed);
      if (id) return id;
    } catch {
      // ignore non-JSON lines
    }
  }

  // 3. Pretty-printed JSON block after non-JSON prefix lines
  const lastClose = raw.lastIndexOf('}');
  if (lastClose > 0) {
    let idx = raw.indexOf('{');
    while (idx !== -1 && idx < lastClose) {
      try {
        const parsed = JSON.parse(raw.slice(idx, lastClose + 1));
        const id = pickSessionIdFromObject(parsed);
        if (id) return id;
      } catch {
        // try next '{'
      }
      idx = raw.indexOf('{', idx + 1);
    }
  }

  return null;
}

function safeReadJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function readJobSessionInfo(jobDir) {
  const absDir = path.resolve(jobDir);
  const resultPath = path.join(absDir, 'result.json');
  const metaPath = path.join(absDir, 'meta.json');
  const result = safeReadJson(resultPath);
  const meta = safeReadJson(metaPath);
  const exists = Boolean(result || meta);

  const rawSid =
    (typeof result?.session_id === 'string' && result.session_id.trim()) ||
    (typeof meta?.session_id === 'string' && meta.session_id.trim()) ||
    null;

  return {
    exists,
    job_dir: absDir,
    job: path.basename(absDir),
    meta,
    result,
    tool: result?.tool ?? meta?.tool ?? null,
    model: result?.model ?? meta?.model ?? null,
    session_id: rawSid,
    status: result?.status ?? null,
    finished: result?.finished ?? null,
    session_deleted: result?.session_deleted === true,
  };
}

export function buildJsonOutputArgs(tool) {
  const s = tool?.session;
  if (s?.id_source === 'json_output' && Array.isArray(s.json_args) && s.json_args.length > 0) {
    return [...s.json_args];
  }
  return [];
}

export function buildResumeArgs(tool, { baseArgs, model, prompt, sessionId }) {
  const resumeTemplate = tool?.session?.resume_args;
  if (!Array.isArray(resumeTemplate) || resumeTemplate.length === 0) {
    return null;
  }
  const hasPromptPlaceholder = resumeTemplate.some((arg) => arg.includes('{prompt}'));
  const substituted = resumeTemplate.map((arg) =>
    arg
      .replace(/\{model\}/g, model)
      .replace(/\{prompt\}/g, prompt)
      .replace(/\{session\}/g, sessionId),
  );
  if (hasPromptPlaceholder) {
    return substituted;
  }
  return [...baseArgs, ...substituted];
}

export function buildDeleteArgs(tool, sessionId) {
  const deleteTemplate = tool?.session?.delete_args;
  if (!Array.isArray(deleteTemplate) || deleteTemplate.length === 0) {
    return null;
  }
  if (!deleteTemplate.some((arg) => arg.includes('{session}'))) {
    return null;
  }
  if (!isValidSessionId(sessionId)) {
    return null;
  }
  return deleteTemplate.map((arg) => arg.replace(/\{session\}/g, sessionId.trim()));
}
