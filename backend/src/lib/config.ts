/**
 * Central JWT secret resolution.
 *
 * - Uses JWT_SECRET from the environment when present.
 * - Fails fast at startup in production if it is missing, so the server can
 *   never silently run with a publicly known signing key.
 * - Falls back to an insecure development-only key locally, with a warning.
 */
const resolveJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) return secret;

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "JWT_SECRET environment variable is required in production. " +
        "Set it (e.g. `openssl rand -hex 32`) before starting the server."
    );
  }

  console.warn(
    "[config] JWT_SECRET is not set — using the insecure development fallback. " +
      "Set JWT_SECRET before deploying."
  );
  return "smart-canteen-secret-key";
};

export const JWT_SECRET = resolveJwtSecret();
