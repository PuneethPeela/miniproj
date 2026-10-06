import { expect } from "vitest";
import { AppError } from "../../src/middleware/error.middleware";

/**
 * Awaits a promise that is expected to reject with an AppError and asserts
 * the status code (and optionally a substring of the message).
 */
export const expectAppError = async (
  promise: Promise<unknown>,
  statusCode: number,
  messagePart?: string
): Promise<AppError> => {
  let caught: unknown;
  let rejected = false;
  try {
    await promise;
  } catch (error) {
    rejected = true;
    caught = error;
  }

  expect(rejected, "expected the promise to reject").toBe(true);
  expect(caught).toBeInstanceOf(AppError);
  const err = caught as AppError;
  expect(err.statusCode).toBe(statusCode);
  if (messagePart !== undefined) {
    expect(err.message).toContain(messagePart);
  }
  return err;
};
