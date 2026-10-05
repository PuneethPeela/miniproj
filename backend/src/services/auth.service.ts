import crypto from "crypto";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import {
  ALLOWED_EMAIL_DOMAIN,
  EMAIL_TOO_SHORT_MESSAGE,
  INVALID_ROLE_MESSAGE,
  PASSWORD_TOO_SHORT_MESSAGE,
  REGISTERABLE_ROLES,
  ROLL_NUMBER_MISMATCH_MESSAGE,
  deriveRollNumber,
  isAllowedEmail,
  isStrongEnoughPassword,
  normalizeEmail,
  normalizeRollNumber,
  rollNumberMatchesEmail,
} from "../lib/account-rules";

import { JWT_SECRET } from "../lib/config";
const JWT_EXPIRES_IN = "7d";

/** Constant-time string comparison (length mismatch still returns false). */
const safeEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const hashPassword = async (password: string): Promise<string> => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt as crypto.BinaryLike, 64).toString("hex");
  return `${salt}:${hash}`;
};

const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const hashToVerify = crypto.scryptSync(password, salt as crypto.BinaryLike, 64).toString("hex");
  return safeEqual(hash, hashToVerify);
};

const generateToken = (user: { id: string; email: string; role: string; name: string }): string => {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

export const register = async (
  name: string,
  email: string,
  password: string,
  role: string,
  rollNumber: string
) => {
  const normalizedEmail = normalizeEmail(email);
  const normalizedName = String(name ?? "").trim();

  if (!normalizedName) {
    throw new AppError("Please enter your full name.", 400);
  }

  // Server-side domain restriction — client validation is never trusted
  if (!isAllowedEmail(normalizedEmail)) {
    throw new AppError(
      `Please use your official @${ALLOWED_EMAIL_DOMAIN} email address to register.`,
      403
    );
  }

  // Roll number must be the last 3 characters of the email local part
  if (deriveRollNumber(normalizedEmail).length !== 3) {
    throw new AppError(EMAIL_TOO_SHORT_MESSAGE, 400);
  }
  if (!rollNumberMatchesEmail(rollNumber, normalizedEmail)) {
    throw new AppError(ROLL_NUMBER_MISMATCH_MESSAGE, 400);
  }
  const normalizedRoll = normalizeRollNumber(rollNumber);

  if (!isStrongEnoughPassword(password)) {
    throw new AppError(PASSWORD_TOO_SHORT_MESSAGE, 400);
  }

  if (!(REGISTERABLE_ROLES as readonly string[]).includes(role)) {
    throw new AppError(INVALID_ROLE_MESSAGE, 400);
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });
  if (existingUser) {
    throw new AppError(
      "This email is already registered — try logging in instead.",
      409
    );
  }

  const hashedPassword = await hashPassword(password);

  const user = await prisma.user.create({
    data: {
      name: normalizedName,
      email: normalizedEmail,
      rollNumber: normalizedRoll,
      passwordHash: hashedPassword as string,
      role: role as "STUDENT" | "KITCHEN_STAFF" | "MANAGER",
      provider: "local",
      profileComplete: true,
    },
  });

  const token = generateToken(user);

  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    token,
  };
};

export const login = async (email: string, password: string) => {
  const normalizedEmail = normalizeEmail(email);

  // Sign-in is restricted to college accounts as well
  if (!isAllowedEmail(normalizedEmail)) {
    throw new AppError(
      `Only @${ALLOWED_EMAIL_DOMAIN} accounts can sign in. Please use your college email.`,
      403
    );
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });
  if (!user) {
    throw new AppError(
      "No account found with this email address. Please create one from the Register page.",
      401
    );
  }

  // Google-only users don't have a password
  if (user.provider === "google" && !user.passwordHash) {
    throw new AppError(
      "This account uses Google Sign-In. Please sign in with Google instead.",
      401
    );
  }

  if (!user.passwordHash) {
    throw new AppError(
      "This account has no password set. Use 'Forgot password?' to set one.",
      401
    );
  }

  const isValid = await verifyPassword(password, user.passwordHash);
  if (!isValid) {
    throw new AppError(
      "Incorrect password. Please try again or reset it with 'Forgot password?'.",
      401
    );
  }

  const token = generateToken(user);

  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    token,
  };
};

export const getProfile = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      rollNumber: true,
      role: true,
      provider: true,
      profileComplete: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AppError("User not found", 404);
  }

  return user;
};
