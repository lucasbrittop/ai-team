function matchesAny(haystack, patterns) {
  if (!Array.isArray(patterns) || patterns.length === 0) return false;
  return patterns.some((pat) => {
    if (typeof pat !== 'string' || pat.length === 0) return false;
    return haystack.includes(pat.toLowerCase());
  });
}

export function classifyOutput(tool, text, exitCode) {
  const hay = String(text ?? '').toLowerCase();

  if (matchesAny(hay, tool?.no_access_patterns)) {
    return 'no_access';
  }
  if (matchesAny(hay, tool?.quota_patterns)) {
    return 'quota';
  }
  if (matchesAny(hay, tool?.login_patterns)) {
    return 'needs_login';
  }
  return exitCode === 0 ? 'ok' : 'error';
}
