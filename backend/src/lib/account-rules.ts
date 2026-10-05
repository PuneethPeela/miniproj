// Single source of truth for account eligibility rules.
// Server-side enforcement only — the frontend mirrors these for UX, but the
// frontend is never trusted.

export const ALLOWED_EMAIL_DOMAIN = "matrusri.edu.in";

/** Trim + lowercase an email for consistent storage/lookup. */
export const normalizeEmail = (email: string): string =>
  String(email ?? "").trim().toLowerCase();

/**
 * Only @matrusri.edu.in accounts may register or sign in.
 * Matches the exact domain (not "sub.matrusri.edu.in" lookalikes like
 * "evil@xmatrusri.edu.in" — the "@" is part of the suffix we match).
 */
export const isAllowedEmail = (email: string): boolean => {
  const normalized = normalizeEmail(email);
  const suffix = `@${ALLOWED_EMAIL_DOMAIN}`;
  return normalized.endsWith(suffix) && normalized.length > suffix.length;
};

/**
 * Roll number = last 3 characters of the email local part.
 * Example: cse24733206@matrusri.edu.in → "206".
 */
export const deriveRollNumber = (email: string): string => {
  const local = normalizeEmail(email).split("@")[0] ?? "";
  return local.slice(-3);
};

export const normalizeRollNumber = (rollNumber: string): string =>
  String(rollNumber ?? "").trim();

/** Validates a student-entered roll number against their email. */
export const rollNumberMatchesEmail = (
  rollNumber: string,
  email: string
): boolean => {
  const entered = normalizeRollNumber(rollNumber);
  const expected = deriveRollNumber(email);
  return expected.length === 3 && entered === expected;
};

export const ROLL_NUMBER_MISMATCH_MESSAGE =
  "Roll number does not match your email. It must be the last 3 characters of your email address (e.g. cse24733206@matrusri.edu.in → 206).";

export const EMAIL_TOO_SHORT_MESSAGE =
  "Your email must have at least 3 characters before @matrusri.edu.in so a roll number can be derived.";

// ── Password rules ────────────────────────────────────────────────────────

export const MIN_PASSWORD_LENGTH = 8;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;

/** Server-side password policy (the UI meter is advisory only). */
export const isStrongEnoughPassword = (password: string): boolean =>
  typeof password === "string" && password.length >= MIN_PASSWORD_LENGTH;

// ── Registration roles ────────────────────────────────────────────────────

/**
 * Roles a user may self-select at registration.
 * (Manager accounts are provisioned, never self-registered.)
 */
export const REGISTERABLE_ROLES = ["STUDENT", "KITCHEN_STAFF"] as const;

export const INVALID_ROLE_MESSAGE =
  "Please choose a valid account type: Student or Kitchen Staff.";
