import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "crypto";
import jwt from "jsonwebtoken";

const nodemailerMock = vi.hoisted(() => ({
  sendMail: vi.fn(),
  createTestAccount: vi.fn(),
  createTransport: vi.fn(),
  getTestMessageUrl: vi.fn(),
}));

vi.mock("nodemailer", () => ({ default: nodemailerMock }));

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import {
  generateOTP,
  requestPasswordReset,
  verifyOTP,
  resetPassword,
} from "../../src/services/otp.service";
import { JWT_SECRET } from "../../src/lib/config";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";
import { expectAppError } from "../helpers/expect-app-error";

const prismaMock = prisma as unknown as PrismaMock;

const COLLEGE_EMAIL = "cse24733206@matrusri.edu.in";

const localUser = {
  id: "user-1",
  name: "Test Student",
  email: COLLEGE_EMAIL,
  provider: "local",
  passwordHash: "old-salt:old-hash",
  otp: null as string | null,
  otpExpires: null as Date | null,
};

const future = (ms: number) => new Date(Date.now() + ms);
const past = (ms: number) => new Date(Date.now() - ms);

describe("generateOTP", () => {
  it("always returns a 6-digit numeric code", () => {
    for (let i = 0; i < 200; i++) {
      const otp = generateOTP();
      expect(otp).toMatch(/^\d{6}$/);
      const value = Number(otp);
      expect(value).toBeGreaterThanOrEqual(100000);
      expect(value).toBeLessThanOrEqual(999999);
    }
  });

  it("does not repeat the same code every time", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateOTP()));
    expect(codes.size).toBeGreaterThan(1);
  });
});

describe("otp.service request → verify flow", () => {
  beforeEach(() => {
    resetPrismaMock(prismaMock);
    nodemailerMock.createTestAccount.mockResolvedValue({
      user: "ethereal-user",
      pass: "ethereal-pass",
    });
    nodemailerMock.createTransport.mockReturnValue({ sendMail: nodemailerMock.sendMail });
    nodemailerMock.sendMail.mockResolvedValue({ messageId: "msg-1" });
    nodemailerMock.getTestMessageUrl.mockReturnValue("https://example.test/preview/1");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("hides whether an account exists (anti-enumeration)", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const unknownResult = await requestPasswordReset("ghost@matrusri.edu.in");

    expect(unknownResult.message).toBe(
      "If an account exists with that email, an OTP has been sent."
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(nodemailerMock.sendMail).not.toHaveBeenCalled();
  });

  it("tells a Google-only account to use Google instead, and sends no OTP", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...localUser, provider: "google" });

    const result = await requestPasswordReset(COLLEGE_EMAIL);

    expect(result.message).toBe(
      "This account uses Google Sign-In. Please sign in with Google instead."
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(nodemailerMock.sendMail).not.toHaveBeenCalled();
  });

  it("stores a 6-digit OTP expiring in 10 minutes and emails it", async () => {
    prismaMock.user.findUnique.mockResolvedValue(localUser);
    const before = Date.now();

    const result = await requestPasswordReset(COLLEGE_EMAIL);

    const updateArgs = prismaMock.user.update.mock.calls[0]?.[0];
    const otp: string = updateArgs.data.otp;
    expect(otp).toMatch(/^\d{6}$/);
    expect(updateArgs.where).toEqual({ id: "user-1" });
    expect(updateArgs.data.otpExpires.getTime()).toBeGreaterThanOrEqual(before + 10 * 60_000 - 1000);
    expect(updateArgs.data.otpExpires.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 1000);

    expect(nodemailerMock.sendMail).toHaveBeenCalledTimes(1);
    const mail = nodemailerMock.sendMail.mock.calls[0]?.[0];
    expect(mail.to).toBe(COLLEGE_EMAIL);
    expect(mail.from).toContain("SmartCanteen");
    expect(mail.subject).toContain("Password Reset");
    expect(mail.html).toContain(otp);
    expect(mail.html).toContain("10 minutes");

    // Same message as the "no such account" path
    expect(result.message).toBe(
      "If an account exists with that email, an OTP has been sent."
    );
  });

  it("still reports success when the mail transport fails", async () => {
    prismaMock.user.findUnique.mockResolvedValue(localUser);
    nodemailerMock.sendMail.mockRejectedValue(new Error("smtp down"));

    const result = await requestPasswordReset(COLLEGE_EMAIL);

    expect(result.message).toContain("OTP has been sent");
    expect(console.error).toHaveBeenCalled();
  });

  it("verifies the OTP requested in the same flow", async () => {
    prismaMock.user.findUnique.mockResolvedValue(localUser);
    await requestPasswordReset(COLLEGE_EMAIL);

    const otp: string = prismaMock.user.update.mock.calls[0]?.[0]?.data?.otp;
    prismaMock.user.findUnique.mockResolvedValue({
      ...localUser,
      otp,
      otpExpires: future(5 * 60_000),
    });

    const { resetToken } = await verifyOTP(COLLEGE_EMAIL, otp);

    const decoded = jwt.verify(resetToken, JWT_SECRET) as jwt.JwtPayload;
    expect(decoded).toMatchObject({ id: "user-1", purpose: "password-reset" });
    expect(prismaMock.user.update).toHaveBeenLastCalledWith({
      where: { id: "user-1" },
      data: { otp: null, otpExpires: null },
    });
  });

  it("rejects the wrong OTP", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      ...localUser,
      otp: "123456",
      otpExpires: future(60_000),
    });

    await expectAppError(verifyOTP(COLLEGE_EMAIL, "654321"), 400, "Invalid OTP");
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("rejects an OTP that is correct but expired", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      ...localUser,
      otp: "123456",
      otpExpires: past(1000),
    });

    await expectAppError(verifyOTP(COLLEGE_EMAIL, "123456"), 400, "OTP has expired");
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("rejects verification when no OTP was ever issued", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      ...localUser,
      otp: null,
      otpExpires: null,
    });

    await expectAppError(verifyOTP(COLLEGE_EMAIL, "123456"), 400, "Invalid or expired OTP");
  });

  it("rejects verification for an unknown email", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expectAppError(verifyOTP("ghost@matrusri.edu.in", "123456"), 400, "Invalid or expired OTP");
  });
});

describe("otp.service.resetPassword", () => {
  const oldPasswordHash = (() => {
    const salt = crypto.randomBytes(16).toString("hex");
    return `${salt}:${crypto.scryptSync("old-password-1", salt, 64).toString("hex")}`;
  })();

  beforeEach(() => {
    resetPrismaMock(prismaMock);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("rejects a garbage reset token", async () => {
    await expectAppError(resetPassword("not-a-token", "new-password-1"), 400, "Invalid or expired reset token");
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("rejects a token issued for another purpose", async () => {
    const wrongPurpose = jwt.sign({ id: "user-1", purpose: "something-else" }, JWT_SECRET, {
      expiresIn: "15m",
    });

    await expectAppError(resetPassword(wrongPurpose, "new-password-1"), 400, "Invalid reset token");
  });

  it("404s when the user vanished", async () => {
    const token = jwt.sign({ id: "ghost", purpose: "password-reset" }, JWT_SECRET, {
      expiresIn: "15m",
    });
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expectAppError(resetPassword(token, "new-password-1"), 404, "User not found");
  });

  it("stores a salted scrypt hash of the new password", async () => {
    const token = jwt.sign({ id: "user-1", purpose: "password-reset" }, JWT_SECRET, {
      expiresIn: "15m",
    });
    prismaMock.user.findUnique.mockResolvedValue({ ...localUser, passwordHash: oldPasswordHash });

    const result = await resetPassword(token, "new-password-1");

    expect(result).toEqual({ message: "Password reset successful" });
    const stored: string = prismaMock.user.update.mock.calls[0]?.[0]?.data?.passwordHash;
    expect(stored).not.toBe("new-password-1");
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);

    const [salt, hash] = stored.split(":");
    expect(crypto.scryptSync("new-password-1", salt as string, 64).toString("hex")).toBe(hash);
    expect(crypto.scryptSync("wrong-password", salt as string, 64).toString("hex")).not.toBe(hash);
  });
});
