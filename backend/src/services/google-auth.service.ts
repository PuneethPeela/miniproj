import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import {
  ALLOWED_EMAIL_DOMAIN,
  EMAIL_TOO_SHORT_MESSAGE,
  ROLL_NUMBER_MISMATCH_MESSAGE,
  deriveRollNumber,
  isAllowedEmail,
  normalizeEmail,
  normalizeRollNumber,
  rollNumberMatchesEmail,
} from "../lib/account-rules";

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const JWT_SECRET = (process.env.JWT_SECRET || "smart-canteen-secret-key") as string;
const JWT_EXPIRES_IN = "7d";

const client = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);

/**
 * Where Google sends the user back after consent.
 * Must match an "Authorized redirect URI" registered in Google Cloud Console.
 */
export const getExpectedRedirectUri = (): string => {
  const explicit = process.env.GOOGLE_REDIRECT_URI;
  if (explicit && explicit.trim()) return explicit.trim();
  const origin = (process.env.CLIENT_ORIGIN ?? "http://localhost:5173").replace(/\/+$/, "");
  return `${origin}/auth/google/callback`;
};

const generateToken = (user: {
  id: string;
  email: string;
  role: string;
  name: string;
}): string => {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

/**
 * Step 2 of the OAuth 2.0 authorization-code flow: exchange the authorization
 * `code` Google redirected to our frontend for tokens. Runs entirely
 * server-side — the client secret never reaches the browser.
 */
export const exchangeAuthorizationCode = async (
  code: string,
  redirectUri?: string
): Promise<string> => {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    throw new AppError(
      "Google Sign-In is not configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET missing).",
      500
    );
  }

  const expectedRedirect = getExpectedRedirectUri();
  if (redirectUri && redirectUri !== expectedRedirect) {
    throw new AppError(
      `Invalid redirect URI. Expected ${expectedRedirect}, got ${redirectUri}.`,
      400
    );
  }

  try {
    const { tokens } = await client.getToken({
      code,
      redirect_uri: expectedRedirect,
    });
    if (!tokens.id_token) {
      throw new AppError("Google did not return an ID token.", 401);
    }
    return tokens.id_token;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "Google sign-in failed: the authorization code could not be verified. Please try again.",
      401
    );
  }
};

export const verifyGoogleToken = async (idToken: string) => {
  const ticket = await client.verifyIdToken({
    idToken,
    audience: GOOGLE_CLIENT_ID,
  });

  const payload = ticket.getPayload();
  if (!payload) {
    throw new AppError("Invalid Google token", 401);
  }

  const { email, name, sub: googleId } = payload;

  if (!email || !name) {
    throw new AppError("Google account missing email or name", 400);
  }

  if (payload.email_verified !== true) {
    throw new AppError(
      "Google could not verify your email address. Please use a verified college Google account.",
      403
    );
  }

  // Hosted-domain (hd) claim — for Google Workspace accounts Google includes
  // `hd`. Reject a mismatch outright (defense in depth beyond the `hd` hint
  // we send on the authorize URL).
  if (payload.hd && payload.hd !== ALLOWED_EMAIL_DOMAIN) {
    throw new AppError(
      `Only @${ALLOWED_EMAIL_DOMAIN} Google accounts are allowed. Please sign in with your college account.`,
      403
    );
  }

  // Authoritative server-side domain re-check on the returned email — this
  // holds even if the `hd` hint/claim is absent or bypassed.
  if (!isAllowedEmail(email)) {
    throw new AppError(
      `Only @${ALLOWED_EMAIL_DOMAIN} emails are allowed. Please sign in with your college email.`,
      403
    );
  }

  return { email: normalizeEmail(email), name, googleId };
};

export const authenticateWithGoogle = async (idToken: string) => {
  const { email, name, googleId } = await verifyGoogleToken(idToken);

  let user = await prisma.user.findUnique({ where: { email } });

  let profileComplete = true;
  let isNewUser = false;

  if (user) {
    // Existing user — update Google info if they re-link
    if (user.provider !== "google") {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { provider: "google" },
      });
    }
    profileComplete = user.profileComplete;
  } else {
    // New user — create with Google auth
    isNewUser = true;
    profileComplete = false;

    user = await prisma.user.create({
      data: {
        name,
        email,
        provider: "google",
        profileComplete: false,
        role: "STUDENT",
      },
    });
  }

  const token = generateToken(user);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
    token,
    profileComplete,
    isNewUser,
  };
};

export const completeProfile = async (
  userId: string,
  rollNumber: string
) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.profileComplete) {
    throw new AppError("Profile already complete", 400);
  }

  // Roll number must be the last 3 characters of the Google email
  if (deriveRollNumber(user.email).length !== 3) {
    throw new AppError(EMAIL_TOO_SHORT_MESSAGE, 400);
  }
  if (!rollNumberMatchesEmail(rollNumber, user.email)) {
    throw new AppError(
      `${ROLL_NUMBER_MISMATCH_MESSAGE} Expected: ${deriveRollNumber(user.email)}`,
      400
    );
  }
  const normalizedRoll = normalizeRollNumber(rollNumber);

  // Check roll number uniqueness
  const existing = await prisma.user.findFirst({
    where: { rollNumber: normalizedRoll, id: { not: userId } },
  });
  if (existing) {
    throw new AppError("Roll number already registered", 409);
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      rollNumber: normalizedRoll,
      profileComplete: true,
    },
  });

  return {
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    rollNumber: updated.rollNumber,
  };
};
