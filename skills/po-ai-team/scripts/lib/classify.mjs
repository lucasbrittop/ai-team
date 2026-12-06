export const DEFAULT_BILLING_PATTERNS = Object.freeze([
  'credit balance is too low',
  'insufficient credit',
  'payment required',
  '402',
  'billing',
]);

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
  const billingPatterns = Array.isArray(tool?.billing_patterns)
    ? tool.billing_patterns
    : DEFAULT_BILLING_PATTERNS;
  if (matchesAny(hay, billingPatterns)) {
    return 'billing';
  }
  if (matchesAny(hay, tool?.quota_patterns)) {
    return 'quota';
  }
  if (matchesAny(hay, tool?.login_patterns)) {
    return 'needs_login';
  }
  return exitCode === 0 ? 'ok' : 'error';
}
