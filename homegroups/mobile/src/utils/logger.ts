import {
  getCrashlytics,
  log,
  recordError,
} from '@react-native-firebase/crashlytics';

/**
 * App-wide logger. Use it instead of console.*.
 *
 * `context` leaves the device in release builds, so it must be a static
 * description ("Loading group data"), never a name, email, phone number or
 * recovery detail. Nothing else does: `detail` is printed in development only,
 * and an error is reported by its name, a short machine code and its stack
 * frames, never its message (server errors can quote user data).
 */
const isDev = () => __DEV__ === true;

const safely = (send: () => void) => {
  try {
    send();
  } catch {
    // Reporting must never take the app down.
  }
};

const print = (
  write: (...args: unknown[]) => void,
  context: string,
  detail: unknown,
) => (detail === undefined ? write(context) : write(context, detail));

// Firebase-style codes ("functions/not-found", "permission-denied").
const MACHINE_CODE = /^[a-z0-9]+(?:[-_/][a-z0-9]+)*$/i;

// Frame-shaped lines only: V8/Hermes `    at fn (file:1:2)`, JSC `fn@file:1:2`
// or `fn@[native code]`. Anything else could be message text.
const FRAME = /^(?:\s+at\s+\S|[^@\n]*@(?:\S+:\d+(?::\d+)?|\[native code\])$)/;

function stackFrames(error: Error): string[] {
  let stack = error.stack ?? '';
  // Hermes/V8 print `${name}: ${message}` first; the message may span lines.
  // JSC prints no header, so there is nothing to strip.
  const header = error.message ? `${error.name}: ${error.message}` : error.name;
  if (stack.startsWith(header)) {
    stack = stack.slice(header.length);
  }
  return stack.split('\n').filter(line => FRAME.test(line));
}

/** The error's code when it is a short machine code, else undefined. */
function machineCode(error: unknown): string | undefined {
  const code = (error as {code?: unknown} | null | undefined)?.code;
  return typeof code === 'string' &&
    code.length <= 64 &&
    MACHINE_CODE.test(code)
    ? code
    : undefined;
}

const withCode = (context: string, error: unknown) => {
  const code = machineCode(error);
  return code ? `${context} (${code})` : context;
};

// Failures the app expects and handles: offline, bad input, stale
// permissions. Bare codes match with or without a "functions/" or
// "firestore/" prefix; auth codes match exactly.
const EXPECTED_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'cancelled',
  'resource-exhausted',
  'invalid-argument',
  'not-found',
  'already-exists',
  'permission-denied',
  'unauthenticated',
]);
const EXPECTED_AUTH_CODES = new Set([
  'auth/network-request-failed',
  'auth/too-many-requests',
  'auth/wrong-password',
  'auth/invalid-credential',
  'auth/invalid-email',
  'auth/user-not-found',
  'auth/email-already-in-use',
  'auth/weak-password',
]);

export function isExpectedFailure(error: unknown): boolean {
  const code = machineCode(error);
  if (!code) {
    return false;
  }
  return (
    EXPECTED_AUTH_CODES.has(code) ||
    EXPECTED_CODES.has(code.replace(/^(functions|firestore)\//, ''))
  );
}

// Redux Toolkit rejects a thunk whose condition() skipped it (data cached).
const isSkippedThunk = (error: unknown) =>
  (error as {name?: unknown} | null | undefined)?.name === 'ConditionError';

function reportable(context: string, error: unknown): Error {
  if (!(error instanceof Error)) {
    return new Error(context);
  }
  const message = withCode(context, error);
  const sanitized = new Error(message);
  sanitized.name = error.name;
  const frames = stackFrames(error);
  if (frames.length) {
    sanitized.stack = [`${error.name}: ${message}`, ...frames].join('\n');
  }
  return sanitized;
}

export const logger = {
  /**
   * An unexpected failure. Expected ones (see isExpectedFailure) are
   * downgraded to a warning and a skipped cached fetch to debug, so only
   * real bugs reach Crashlytics.
   */
  error(context: string, error?: unknown): void {
    if (isSkippedThunk(error)) {
      logger.debug(context, error);
      return;
    }
    if (isExpectedFailure(error)) {
      if (isDev()) {
        print(console.warn, context, error);
        return;
      }
      safely(() => log(getCrashlytics(), `WARN ${withCode(context, error)}`));
      return;
    }
    if (isDev()) {
      print(console.error, context, error);
      return;
    }
    safely(() => {
      log(getCrashlytics(), context);
      recordError(getCrashlytics(), reportable(context, error));
    });
  },

  warn(context: string, detail?: unknown): void {
    if (isDev()) {
      print(console.warn, context, detail);
      return;
    }
    safely(() => log(getCrashlytics(), `WARN ${context}`));
  },

  debug(context: string, detail?: unknown): void {
    if (isDev()) {
      print(console.log, context, detail);
    }
  },
};
