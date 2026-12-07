import crashlytics from '@react-native-firebase/crashlytics';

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

function reportable(context: string, error: unknown): Error {
  if (!(error instanceof Error)) {
    return new Error(context);
  }
  const code = (error as {code?: unknown}).code;
  const message =
    typeof code === 'string' && code.length <= 64 && MACHINE_CODE.test(code)
      ? `${context} (${code})`
      : context;
  const sanitized = new Error(message);
  sanitized.name = error.name;
  const frames = stackFrames(error);
  if (frames.length) {
    sanitized.stack = [`${error.name}: ${message}`, ...frames].join('\n');
  }
  return sanitized;
}

export const logger = {
  error(context: string, error?: unknown): void {
    if (isDev()) {
      print(console.error, context, error);
      return;
    }
    safely(() => {
      crashlytics().log(context);
      crashlytics().recordError(reportable(context, error));
    });
  },

  warn(context: string, detail?: unknown): void {
    if (isDev()) {
      print(console.warn, context, detail);
      return;
    }
    safely(() => crashlytics().log(`WARN ${context}`));
  },

  debug(context: string, detail?: unknown): void {
    if (isDev()) {
      print(console.log, context, detail);
    }
  },
};
