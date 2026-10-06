import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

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

import type { PrismaMock } from "../helpers/prisma-mock";

const SMTP_KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"] as const;

const COLLEGE_EMAIL = "cse24733206@matrusri.edu.in";

const localUser = {
  id: "user-1",
  name: "Test Student",
  email: COLLEGE_EMAIL,
  provider: "local",
  passwordHash: "salt:hash",
  otp: null,
  otpExpires: null,
};

/**
 * The OTP service caches its transport for the module lifetime, so every case
 * loads a fresh copy of the module (and of the mocked prisma singleton).
 *
 * NOTE: the two imports must stay sequential — concurrently importing the
 * module under test and the mocked dependency races the async `vi.mock`
 * factory and lets the real Prisma client slip through.
 */
const loadOtpService = async () => {
  vi.resetModules();
  const otpModule = await import("../../src/services/otp.service");
  const prismaModule = await import("../../src/lib/prisma");
  return {
    otp: otpModule,
    prisma: prismaModule.default as unknown as PrismaMock,
  };
};

const transportConfig = () => nodemailerMock.createTransport.mock.calls[0]?.[0] as Record<
  string,
  unknown
>;

describe("OTP mail transport selection", () => {
  beforeEach(() => {
    for (const key of SMTP_KEYS) delete process.env[key];
    nodemailerMock.createTestAccount.mockResolvedValue({
      user: "ethereal-user",
      pass: "ethereal-pass",
    });
    nodemailerMock.createTransport.mockReturnValue({ sendMail: nodemailerMock.sendMail });
    nodemailerMock.sendMail.mockResolvedValue({ messageId: "msg-1" });
    nodemailerMock.getTestMessageUrl.mockReturnValue("https://example.test/preview/1");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterAll(() => {
    for (const key of SMTP_KEYS) delete process.env[key];
  });

  it("uses real SMTP when SMTP_HOST is configured", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "smtp-user";
    process.env.SMTP_PASS = "smtp-pass";
    process.env.SMTP_FROM = '"Smart Canteen" <reset@matrusri.edu.in>';

    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    expect(transportConfig()).toEqual({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      auth: { user: "smtp-user", pass: "smtp-pass" },
    });
    expect(nodemailerMock.createTestAccount).not.toHaveBeenCalled();

    const mail = nodemailerMock.sendMail.mock.calls[0]?.[0];
    expect(mail.from).toBe('"Smart Canteen" <reset@matrusri.edu.in>');
    expect(mail.to).toBe(COLLEGE_EMAIL);
  });

  it("enables TLS automatically on port 465", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_PORT = "465";
    process.env.SMTP_USER = "smtp-user";
    process.env.SMTP_PASS = "smtp-pass";

    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    expect(transportConfig()).toMatchObject({ port: 465, secure: true });
  });

  it("omits auth entirely when no SMTP user is configured", async () => {
    process.env.SMTP_HOST = "smtp.example.com";

    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    expect(transportConfig()).toMatchObject({ host: "smtp.example.com", port: 587 });
    expect(transportConfig()).not.toHaveProperty("auth");
  });

  it("falls back to port 587 when SMTP_PORT is unusable", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_PORT = "not-a-number";

    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    expect(transportConfig()).toMatchObject({ port: 587, secure: false });
  });

  it("uses an Ethereal dev account when SMTP is not configured", async () => {
    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    expect(nodemailerMock.createTestAccount).toHaveBeenCalledTimes(1);
    expect(transportConfig()).toEqual({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: { user: "ethereal-user", pass: "ethereal-pass" },
    });

    const mail = nodemailerMock.sendMail.mock.calls[0]?.[0];
    expect(mail.from).toBe('"SmartCanteen" <noreply@smartcanteen.app>');
  });

  it("warns (and does not crash) in production without SMTP configured", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    try {
      const { otp, prisma } = await loadOtpService();
      prisma.user.findUnique.mockResolvedValue(localUser);

      await expect(otp.requestPasswordReset(COLLEGE_EMAIL)).resolves.toMatchObject({
        message: expect.stringContaining("OTP has been sent"),
      });
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("SMTP_HOST is not set"));
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it("never prints SMTP credentials to the log", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_USER = "smtp-user";
    process.env.SMTP_PASS = "super-secret-smtp-pass";
    process.env.SMTP_FROM = '"Smart Canteen" <reset@matrusri.edu.in>';

    const { otp, prisma } = await loadOtpService();
    prisma.user.findUnique.mockResolvedValue(localUser);
    nodemailerMock.sendMail.mockRejectedValue(new Error("boom"));

    await otp.requestPasswordReset(COLLEGE_EMAIL);

    const logged = [
      ...vi.mocked(console.log).mock.calls,
      ...vi.mocked(console.warn).mock.calls,
      ...vi.mocked(console.error).mock.calls,
    ]
      .flat()
      .map((value) => String(value));

    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).not.toContain("super-secret-smtp-pass");
      expect(line).not.toContain("smtp-user");
    }
  });
});
