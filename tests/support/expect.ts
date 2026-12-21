import { expect } from "vitest";
import { AppError, type ErrorCode } from "@/server/errors";

/** Asserts that a call is refused with one precise reason. */
export async function refuses(run: Promise<unknown>, code: ErrorCode) {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected "${code}", but the call succeeded`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}
