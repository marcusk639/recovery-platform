/**
 * Web app logger. Use it instead of console.*.
 *
 * The web app has no error reporting service, so this only writes to the
 * browser console. In production it prints the static context (plus a short
 * error code for errors) and never the detail: error messages and payloads
 * can carry names and emails. Expected failures (bad input, not found,
 * expired links, offline) print as warnings.
 */

const isProduction = () => process.env.NODE_ENV === "production";

// Firebase-style codes ("functions/not-found", "auth/expired-action-code").
const MACHINE_CODE = /^[a-z0-9]+(?:[-_/][a-z0-9]+)*$/i;

const EXPECTED_CODES = new Set([
  "unavailable",
  "deadline-exceeded",
  "cancelled",
  "resource-exhausted",
  "invalid-argument",
  "not-found",
  "already-exists",
  "permission-denied",
  "unauthenticated",
]);
const EXPECTED_AUTH_CODES = new Set([
  "auth/network-request-failed",
  "auth/too-many-requests",
  "auth/invalid-action-code",
  "auth/expired-action-code",
  "auth/invalid-email",
  "auth/user-not-found",
  "auth/wrong-password",
  "auth/invalid-credential",
  "auth/popup-closed-by-user",
]);

function machineCode(error) {
  const code = error?.code;
  return typeof code === "string" &&
    code.length <= 64 &&
    MACHINE_CODE.test(code)
    ? code
    : undefined;
}

export function isExpectedFailure(error) {
  const code = machineCode(error);
  if (!code) {
    return false;
  }
  return (
    EXPECTED_AUTH_CODES.has(code) ||
    EXPECTED_CODES.has(code.replace(/^(functions|firestore)\//, ""))
  );
}

const withCode = (context, error) => {
  const code = machineCode(error);
  return code ? `${context} (${code})` : context;
};

function print(write, context, detail) {
  if (isProduction() || detail === undefined) {
    write(context);
  } else {
    write(context, detail);
  }
}

export const logger = {
  /** An unexpected failure; expected ones print as warnings. */
  error(context, error) {
    const write = isExpectedFailure(error) ? console.warn : console.error;
    if (isProduction()) {
      write(withCode(context, error));
    } else {
      print(write, context, error);
    }
  },

  warn(context, detail) {
    print(console.warn, context, detail);
  },

  /** Development only. */
  debug(context, detail) {
    if (!isProduction()) {
      print(console.log, context, detail);
    }
  },
};
