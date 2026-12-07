import * as logger from "firebase-functions/logger";

// HttpsError codes a callable throws for the caller's own mistakes. They are
// expected, so they are warnings, not errors in Error Reporting.
// failed-precondition stays an error: here it mostly means misconfiguration.
const EXPECTED_CODES = new Set([
  "invalid-argument",
  "not-found",
  "already-exists",
  "permission-denied",
  "unauthenticated",
  "resource-exhausted",
]);

export function isExpectedFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const { code, type } = error as { code?: unknown; type?: unknown };
  return (
    (typeof code === "string" && EXPECTED_CODES.has(code)) ||
    type === "StripeCardError"
  );
}

/**
 * Logs a caught error: expected client failures as warnings, anything else as
 * an error. Takes the same arguments as logger.error.
 */
export function logFailure(
  message: string,
  error: unknown,
  ...rest: unknown[]
): void {
  if (isExpectedFailure(error)) {
    logger.warn(message, error, ...rest);
  } else {
    logger.error(message, error, ...rest);
  }
}
