// Client-side mirror of backend/src/lib/account-rules.ts — UX only.
// The server re-validates everything; never treat these as security.

export const COLLEGE_DOMAIN = 'matrusri.edu.in';

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

export const isCollegeEmail = (email: string): boolean => {
  const normalized = normalizeEmail(email);
  const suffix = `@${COLLEGE_DOMAIN}`;
  return normalized.endsWith(suffix) && normalized.length > suffix.length;
};

/** Roll number = last 3 characters of the email local part (e.g. ...206 → 206). */
export const deriveRollNumber = (email: string): string => {
  const local = normalizeEmail(email).split('@')[0] ?? '';
  return local.slice(-3);
};

export const rollNumberMatchesEmail = (rollNumber: string, email: string): boolean => {
  const expected = deriveRollNumber(email);
  return expected.length === 3 && rollNumber.trim() === expected;
};

// ── Password rules (mirror of backend/src/lib/account-rules.ts) ────────────

export const MIN_PASSWORD_LENGTH = 8;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;

export type PasswordStrengthLabel = 'Weak' | 'Medium' | 'Strong' | 'Very Strong';

export interface PasswordStrength {
  /** 0–6 */
  score: number;
  label: PasswordStrengthLabel;
  /** 0–100 fill of the meter bar */
  percent: number;
  barClass: string;
  textClass: string;
}

/**
 * Heuristic strength score — length plus character variety.
 * 0–1 Weak · 2–3 Medium · 4–5 Strong · 6 Very Strong
 */
export const passwordStrength = (password: string): PasswordStrength => {
  const pw = password ?? '';
  let score = 0;

  if (pw.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (pw.length >= 12) score += 1;
  if (pw.length >= 16) score += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  const label: PasswordStrengthLabel =
    score <= 1 ? 'Weak' : score <= 3 ? 'Medium' : score <= 5 ? 'Strong' : 'Very Strong';

  const styles: Record<PasswordStrengthLabel, { barClass: string; textClass: string }> = {
    Weak: { barClass: 'bg-red-500', textClass: 'text-red-600' },
    Medium: { barClass: 'bg-amber-500', textClass: 'text-amber-600' },
    Strong: { barClass: 'bg-indigo-500', textClass: 'text-indigo-600' },
    'Very Strong': { barClass: 'bg-green-500', textClass: 'text-green-600' },
  };

  return {
    score,
    label,
    percent: Math.round((score / 6) * 100),
    barClass: styles[label].barClass,
    textClass: styles[label].textClass,
  };
};
