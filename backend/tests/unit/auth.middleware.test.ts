import { describe, it, expect, beforeEach, vi } from "vitest";
import jwt from "jsonwebtoken";
import type { Response } from "express";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import { authenticate, authorize } from "../../src/middleware/auth.middleware";
import { AppError } from "../../src/middleware/error.middleware";
import { JWT_SECRET } from "../../src/lib/config";
import type { AuthRequest } from "../../src/types";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";

const prismaMock = prisma as unknown as PrismaMock;

const baseUser = {
  id: "user-1",
  email: "cse24733206@matrusri.edu.in",
  role: "STUDENT",
  name: "Test Student",
};

const signToken = (
  payload: Record<string, unknown> = baseUser,
  options: jwt.SignOptions = {}
): string => jwt.sign(payload, JWT_SECRET, { expiresIn: "1h", ...options });

const makeReq = (authorization?: string): AuthRequest =>
  ({ headers: authorization ? { authorization } : {} } as unknown as AuthRequest);

const res = {} as Response;

const firstError = (next: ReturnType<typeof vi.fn>): AppError =>
  next.mock.calls[0]?.[0] as AppError;

describe("authenticate", () => {
  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash: "x" });
  });

  it("accepts a valid bearer token and attaches the user from the database", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      ...baseUser,
      role: "MANAGER",
      name: "Db Name",
    });

    const next = vi.fn();
    const req = makeReq(`Bearer ${signToken()}`);

    await authenticate(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.user).toEqual({
      id: "user-1",
      email: "cse24733206@matrusri.edu.in",
      role: "MANAGER",
      name: "Db Name",
    });
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
    });
  });

  it("rejects a missing Authorization header with 401", async () => {
    const next = vi.fn();

    await authenticate(makeReq(), res, next);

    const err = firstError(next);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(401);
    expect(err.message).toBe("No token provided");
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("rejects a non-Bearer Authorization header with 401", async () => {
    const next = vi.fn();

    await authenticate(makeReq(`Basic ${signToken()}`), res, next);

    expect(firstError(next).statusCode).toBe(401);
    expect(firstError(next).message).toBe("No token provided");
  });

  it("rejects a token signed with a different secret", async () => {
    const next = vi.fn();
    const forged = jwt.sign(baseUser, "some-other-secret", { expiresIn: "1h" });

    await authenticate(makeReq(`Bearer ${forged}`), res, next);

    expect(firstError(next).statusCode).toBe(401);
    expect(firstError(next).message).toBe("Invalid token");
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("rejects an expired token", async () => {
    const next = vi.fn();
    const expired = jwt.sign(baseUser, JWT_SECRET, { expiresIn: -3600 });

    await authenticate(makeReq(`Bearer ${expired}`), res, next);

    expect(firstError(next).statusCode).toBe(401);
    expect(firstError(next).message).toBe("Invalid token");
  });

  it("rejects garbage tokens", async () => {
    const next = vi.fn();

    await authenticate(makeReq("Bearer not-a-jwt"), res, next);

    expect(firstError(next).statusCode).toBe(401);
    expect(firstError(next).message).toBe("Invalid token");
  });

  it("rejects a valid token whose user no longer exists", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const next = vi.fn();

    await authenticate(makeReq(`Bearer ${signToken()}`), res, next);

    expect(firstError(next).statusCode).toBe(401);
    expect(firstError(next).message).toBe("User not found");
  });
});

describe("authorize", () => {
  const authorizeStaff = authorize("KITCHEN_STAFF", "MANAGER");

  it("rejects an unauthenticated request with 401", () => {
    const next = vi.fn();

    authorizeStaff(makeReq(), res, next);

    const err = firstError(next);
    expect(err.statusCode).toBe(401);
    expect(err.message).toBe("Not authenticated");
  });

  it("rejects a role outside the allowed list with 403", () => {
    const next = vi.fn();
    const req = makeReq();
    req.user = { ...baseUser, role: "STUDENT" };

    authorizeStaff(req, res, next);

    const err = firstError(next);
    expect(err.statusCode).toBe(403);
    expect(err.message).toBe("Not authorized");
  });

  it("lets an allowed role through", () => {
    const next = vi.fn();
    const req = makeReq();
    req.user = { ...baseUser, role: "KITCHEN_STAFF" };

    authorizeStaff(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0);
  });

  it("does not let PROFESSOR into a KITCHEN_STAFF/MANAGER route", () => {
    const next = vi.fn();
    const req = makeReq();
    req.user = { ...baseUser, role: "PROFESSOR" };

    authorizeStaff(req, res, next);

    expect(firstError(next).statusCode).toBe(403);
  });
});
