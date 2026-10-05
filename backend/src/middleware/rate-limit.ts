import { rateLimit } from "express-rate-limit";

const tooMany = (error: string) => ({
  success: false,
  error,
});

/** General API ceiling — protects every /api route from bursts. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Too many requests. Please slow down and try again shortly."),
});

/** Login / registration / Google sign-in — slows credential stuffing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Too many sign-in attempts. Please wait a few minutes and try again."),
});

/** Password-reset OTP endpoints — the strictest bucket. */
export const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Too many password-reset requests. Please wait a few minutes and try again."),
});
