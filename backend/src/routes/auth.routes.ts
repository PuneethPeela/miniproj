import { Router } from "express";
import * as authController from "../controllers/auth.controller";
import { authenticate } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";
import { authLimiter, otpLimiter } from "../middleware/rate-limit";

const router = Router();

// ── Email/Password Auth ───────────────────────────────────────────────────

router.post(
  "/register",
  authLimiter,
  validate([
    { field: "name", label: "Name", required: true, type: "string", minLength: 2 },
    { field: "email", label: "Email", required: true, type: "string" },
    { field: "password", label: "Password", required: true, type: "string", minLength: 8 },
    { field: "role", label: "Role", required: true, type: "string" },
    { field: "rollNumber", label: "Roll number", required: true, type: "string" },
  ]),
  authController.register
);

router.post(
  "/login",
  authLimiter,
  validate([
    { field: "email", label: "Email", required: true, type: "string" },
    { field: "password", label: "Password", required: true, type: "string" },
  ]),
  authController.login
);

router.get("/profile", authenticate, authController.getProfile);

// ── Google OAuth ──────────────────────────────────────────────────────────

router.post("/google", authLimiter, authController.googleLogin);

router.post(
  "/complete-profile",
  authenticate,
  validate([
    { field: "rollNumber", label: "Roll number", required: true, type: "string" },
  ]),
  authController.completeProfile
);

// ── Password Reset (OTP) ──────────────────────────────────────────────────

router.post("/forgot-password", otpLimiter, authController.forgotPassword);

router.post("/verify-otp", otpLimiter, authController.verifyOTP);

router.post("/reset-password", otpLimiter, authController.resetPassword);

export default router;
