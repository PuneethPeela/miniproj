import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "crypto";
import jwt from "jsonwebtoken";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import { register, login, getProfile } from "../../src/services/auth.service";
import { JWT_SECRET } from "../../src/lib/config";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";
import { expectAppError } from "../helpers/expect-app-error";

const prismaMock = prisma as unknown as PrismaMock;

const COLLEGE_EMAIL = "cse24733206@matrusri.edu.in";

/** Mirrors the service's own scrypt storage format: `salt:hash`. */
const hashFor = (password: string): string => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
};

const validRegistration = () => ({
  name: "Test Student",
  email: COLLEGE_EMAIL,
  password: "super-secret-1",
  role: "STUDENT",
  rollNumber: "206",
});

describe("auth.service.register", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("creates a normalized user and returns a signed JWT", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation(async (args?: { data?: Record<string, unknown> }) => ({
      id: "user-1",
      ...args?.data,
    }));

    const result = await register(
      "  Test Student ",
      "  CSE24733206@Matrusri.EDU.IN ",
      "super-secret-1",
      "STUDENT",
      " 206 "
    );

    expect(prismaMock.user.create).toHaveBeenCalledTimes(1);
    const created = prismaMock.user.create.mock.calls[0]?.[0]?.data;
    expect(created).toMatchObject({
      name: "Test Student",
      email: COLLEGE_EMAIL,
      rollNumber: "206",
      role: "STUDENT",
      provider: "local",
      profileComplete: true,
    });
    expect(created.passwordHash).not.toContain("super-secret-1");
    expect(created.passwordHash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);

    const decoded = jwt.verify(result.token, JWT_SECRET) as jwt.JwtPayload;
    expect(decoded).toMatchObject({
      id: "user-1",
      email: COLLEGE_EMAIL,
      role: "STUDENT",
      name: "Test Student",
    });
    expect(result.user).toEqual({
      id: "user-1",
      name: "Test Student",
      email: COLLEGE_EMAIL,
      role: "STUDENT",
    });
  });

  it("rejects a non-college email with 403 before touching the database", async () => {
    await expectAppError(
      register("Test Student", "someone@gmail.com", "super-secret-1", "STUDENT", "206"),
      403,
      "@matrusri.edu.in"
    );
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("rejects a roll number that does not match the email", async () => {
    await expectAppError(
      register("Test Student", COLLEGE_EMAIL, "super-secret-1", "STUDENT", "999"),
      400,
      "Roll number does not match"
    );
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("rejects an email whose local part is too short to derive a roll number", async () => {
    await expectAppError(
      register("Test Student", "ab@matrusri.edu.in", "super-secret-1", "STUDENT", "ab"),
      400,
      "at least 3 characters before @matrusri.edu.in"
    );
  });

  it("rejects a weak password", async () => {
    await expectAppError(
      register("Test Student", COLLEGE_EMAIL, "short", "STUDENT", "206"),
      400,
      "at least 8 characters"
    );
  });

  it("rejects a role that cannot be self-registered", async () => {
    await expectAppError(
      register("Test Student", COLLEGE_EMAIL, "super-secret-1", "MANAGER", "206"),
      400,
      "valid account type"
    );
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("rejects an empty name", async () => {
    await expectAppError(
      register("   ", COLLEGE_EMAIL, "super-secret-1", "STUDENT", "206"),
      400,
      "full name"
    );
  });

  it("rejects a duplicate email with 409", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "existing" });

    await expectAppError(
      register("Test Student", COLLEGE_EMAIL, "super-secret-1", "STUDENT", "206"),
      409,
      "already registered"
    );
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

describe("auth.service.login", () => {
  const storedUser = {
    id: "user-1",
    name: "Test Student",
    email: COLLEGE_EMAIL,
    role: "STUDENT",
    provider: "local",
    passwordHash: hashFor("super-secret-1"),
  };

  beforeEach(() => resetPrismaMock(prismaMock));

  it("rejects a non-college email with 403", async () => {
    await expectAppError(login("someone@gmail.com", "whatever"), 403, "college email");
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("rejects an unknown email with 401", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expectAppError(login(COLLEGE_EMAIL, "super-secret-1"), 401, "No account found");
  });

  it("rejects a bad password with 401 and never issues a token", async () => {
    prismaMock.user.findUnique.mockResolvedValue(storedUser);

    await expectAppError(login(COLLEGE_EMAIL, "wrong-password"), 401, "Incorrect password");
  });

  it("rejects Google-only accounts with 401", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      ...storedUser,
      provider: "google",
      passwordHash: null,
    });

    await expectAppError(login(COLLEGE_EMAIL, "super-secret-1"), 401, "Google Sign-In");
  });

  it("rejects accounts with no password set", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...storedUser, passwordHash: null });

    await expectAppError(login(COLLEGE_EMAIL, "super-secret-1"), 401, "no password set");
  });

  it("accepts the correct password and returns a verifiable token", async () => {
    prismaMock.user.findUnique.mockResolvedValue(storedUser);

    const result = await login(COLLEGE_EMAIL, "super-secret-1");

    expect(result.user).toEqual({
      id: "user-1",
      name: "Test Student",
      email: COLLEGE_EMAIL,
      role: "STUDENT",
    });
    const decoded = jwt.verify(result.token, JWT_SECRET) as jwt.JwtPayload;
    expect(decoded).toMatchObject({ id: "user-1", role: "STUDENT" });
    expect(decoded.exp! - decoded.iat!).toBe(7 * 24 * 60 * 60);
  });
});

describe("auth.service.getProfile", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("returns the selected profile fields", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      name: "Test Student",
      email: COLLEGE_EMAIL,
      rollNumber: "206",
      role: "STUDENT",
      provider: "local",
      profileComplete: true,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });

    const profile = await getProfile("user-1");

    expect(profile).toMatchObject({ id: "user-1", rollNumber: "206" });
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "user-1" } })
    );
  });

  it("throws 404 for a missing user", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expectAppError(getProfile("nope"), 404, "User not found");
  });
});
