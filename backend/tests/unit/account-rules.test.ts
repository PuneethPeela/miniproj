import { describe, it, expect } from "vitest";
import {
  ALLOWED_EMAIL_DOMAIN,
  MIN_PASSWORD_LENGTH,
  REGISTERABLE_ROLES,
  deriveRollNumber,
  isAllowedEmail,
  isStrongEnoughPassword,
  normalizeEmail,
  normalizeRollNumber,
  rollNumberMatchesEmail,
} from "../../src/lib/account-rules";

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  CSE24733206@Matrusri.EDU.IN  ")).toBe(
      "cse24733206@matrusri.edu.in"
    );
  });

  it("treats null/undefined as empty string", () => {
    expect(normalizeEmail(undefined as unknown as string)).toBe("");
    expect(normalizeEmail(null as unknown as string)).toBe("");
  });
});

describe("isAllowedEmail", () => {
  it("accepts the exact college domain", () => {
    expect(isAllowedEmail("cse24733206@matrusri.edu.in")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isAllowedEmail("CSE24733206@MATRUSRI.EDU.IN")).toBe(true);
  });

  it("rejects other domains", () => {
    expect(isAllowedEmail("someone@gmail.com")).toBe(false);
    expect(isAllowedEmail("someone@yahoo.co.in")).toBe(false);
  });

  it("rejects look-alike domains that merely contain the suffix", () => {
    expect(isAllowedEmail("x@evilmatrusri.edu.in")).toBe(false);
    expect(isAllowedEmail("x@notmatrusri.edu.in")).toBe(false);
    expect(isAllowedEmail("x@matrusri.edu.in.evil.com")).toBe(false);
  });

  it("rejects subdomains of the college domain", () => {
    expect(isAllowedEmail("x@student.matrusri.edu.in")).toBe(false);
  });

  it("rejects an empty local part", () => {
    expect(isAllowedEmail("@matrusri.edu.in")).toBe(false);
  });

  it("rejects blank input", () => {
    expect(isAllowedEmail("")).toBe(false);
    expect(isAllowedEmail("   ")).toBe(false);
  });
});

describe("deriveRollNumber", () => {
  it("takes the last 3 characters of the local part", () => {
    expect(deriveRollNumber("cse24733206@matrusri.edu.in")).toBe("206");
    expect(deriveRollNumber("CSE24733206@matrusri.edu.in")).toBe("206");
  });

  it("returns the whole local part when shorter than 3 characters", () => {
    expect(deriveRollNumber("ab@matrusri.edu.in")).toBe("ab");
    expect(deriveRollNumber("a@matrusri.edu.in")).toBe("a");
  });

  it("returns an empty string when there is nothing to derive from", () => {
    expect(deriveRollNumber("@matrusri.edu.in")).toBe("");
    expect(deriveRollNumber("")).toBe("");
  });

  it("treats an address without @ as a bare local part", () => {
    expect(deriveRollNumber("garbage")).toBe("age");
  });
});

describe("rollNumberMatchesEmail", () => {
  it("accepts the derived roll number", () => {
    expect(rollNumberMatchesEmail("206", "cse24733206@matrusri.edu.in")).toBe(true);
  });

  it("tolerates surrounding whitespace", () => {
    expect(rollNumberMatchesEmail("  206 ", "cse24733206@matrusri.edu.in")).toBe(true);
  });

  it("rejects a different roll number", () => {
    expect(rollNumberMatchesEmail("205", "cse24733206@matrusri.edu.in")).toBe(false);
    expect(rollNumberMatchesEmail("", "cse24733206@matrusri.edu.in")).toBe(false);
  });

  it("never matches when the email local part is too short to derive a roll number", () => {
    expect(rollNumberMatchesEmail("ab", "ab@matrusri.edu.in")).toBe(false);
    expect(rollNumberMatchesEmail("a", "a@matrusri.edu.in")).toBe(false);
  });
});

describe("normalizeRollNumber", () => {
  it("trims", () => {
    expect(normalizeRollNumber(" 206 ")).toBe("206");
    expect(normalizeRollNumber(undefined as unknown as string)).toBe("");
  });
});

describe("isStrongEnoughPassword", () => {
  it(`accepts passwords of at least ${MIN_PASSWORD_LENGTH} characters`, () => {
    expect(isStrongEnoughPassword("12345678")).toBe(true);
    expect(isStrongEnoughPassword("longer-password")).toBe(true);
  });

  it("rejects shorter passwords", () => {
    expect(isStrongEnoughPassword("1234567")).toBe(false);
    expect(isStrongEnoughPassword("")).toBe(false);
  });

  it("rejects non-string input", () => {
    expect(isStrongEnoughPassword(undefined as unknown as string)).toBe(false);
    expect(isStrongEnoughPassword(12345678 as unknown as string)).toBe(false);
  });
});

describe("registration roles", () => {
  it("only allows self-selection of student and kitchen staff", () => {
    expect([...REGISTERABLE_ROLES]).toEqual(["STUDENT", "KITCHEN_STAFF"]);
    expect((REGISTERABLE_ROLES as readonly string[])).not.toContain("MANAGER");
  });

  it("exposes the college domain constant", () => {
    expect(ALLOWED_EMAIL_DOMAIN).toBe("matrusri.edu.in");
  });
});
