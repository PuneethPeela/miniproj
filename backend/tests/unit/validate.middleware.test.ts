import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";
import { validate } from "../../src/middleware/validate.middleware";
import { AppError } from "../../src/middleware/error.middleware";

const run = (rules: Parameters<typeof validate>[0], body: unknown) => {
  const next = vi.fn();
  const req = { body } as Request;
  validate(rules)(req, {} as Response, next);
  return next;
};

const errorFrom = (next: ReturnType<typeof vi.fn>): AppError =>
  next.mock.calls[0]?.[0] as AppError;

describe("validate middleware", () => {
  it("calls next() with no arguments when every rule passes", () => {
    const next = run(
      [
        { field: "name", label: "Name", required: true, type: "string", minLength: 2 },
        { field: "price", label: "Price", required: true, type: "number" },
      ],
      { name: "Masala Dosa", price: 40 }
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0);
  });

  it("reports every missing required field at once", () => {
    const next = run(
      [
        { field: "name", label: "Name", required: true, type: "string" },
        { field: "email", label: "Email", required: true, type: "string" },
      ],
      {}
    );

    const err = errorFrom(next);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe("Name is required, Email is required");
  });

  it("treats null, undefined and empty string as missing", () => {
    for (const value of [null, undefined, ""]) {
      const next = run(
        [{ field: "email", label: "Email", required: true, type: "string" }],
        { email: value }
      );
      expect(errorFrom(next).message).toBe("Email is required");
    }
  });

  it("rejects values of the wrong type", () => {
    const next = run(
      [
        { field: "name", label: "Name", required: true, type: "string" },
        { field: "price", label: "Price", required: true, type: "number" },
        { field: "items", label: "Items", required: true, type: "array" },
        { field: "available", label: "Available", required: true, type: "boolean" },
      ],
      { name: 42, price: "40", items: {}, available: "yes" }
    );

    expect(errorFrom(next).message).toBe(
      "Name must be a string, Price must be a number, Items must be an array, Available must be a boolean"
    );
  });

  it("enforces minLength on strings only", () => {
    const next = run(
      [{ field: "name", label: "Name", required: true, type: "string", minLength: 2 }],
      { name: "A" }
    );
    expect(errorFrom(next).message).toBe("Name must be at least 2 characters");

    const ok = run(
      [{ field: "name", label: "Name", required: true, type: "string", minLength: 2 }],
      { name: "AB" }
    );
    expect(ok.mock.calls[0]).toHaveLength(0);
  });

  it("allows optional fields to be absent", () => {
    const next = run(
      [{ field: "reason", label: "Reason", type: "string" }],
      {}
    );
    expect(next.mock.calls[0]).toHaveLength(0);
  });

  it("skips type checks for empty values that are not required", () => {
    const next = run(
      [{ field: "reason", label: "Reason", type: "string" }],
      { reason: "" }
    );
    expect(next.mock.calls[0]).toHaveLength(0);
  });
});
