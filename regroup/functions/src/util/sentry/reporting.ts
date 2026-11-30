/**
 * Sentry error reporting for the Cloud Functions (launch-readiness S11).
 *
 * Off unless `SENTRY_DSN` is set (plain env var from `functions/.env.<project>`,
 * not a `defineString`, so a non-interactive deploy never prompts for it), and
 * always off in the Functions emulator and under Jest. Off means no client: every
 * call below is then a no-op and a wrapped handler behaves exactly as before.
 *
 * What may reach Sentry is decided by `scrub.ts` (an allowlist): the error's type,
 * redacted message and stack, plus the tags in SENTRY_TAG_KEYS. No user, request,
 * breadcrumbs, extras or local variables. The light SDK (no OpenTelemetry) is
 * initialized with no default integrations, so nothing instruments http, console
 * or fetch and nothing records request data.
 *
 * Reporting never changes a function's outcome: a wrapped handler's error is
 * rethrown unchanged after the report, so callers see the same response.
 */
import * as Sentry from '@sentry/node-core/light';
import { dropBreadcrumb, scrubEvent } from './scrub';

export type TriggerKind = 'callable' | 'http' | 'scheduled' | 'firestore' | 'webhook';

/** The only tag keys the scrubber keeps; every value set here is non-personal. */
export const SENTRY_TAG_KEYS = ['kind', 'function', 'handler', 'eventType', 'reason'];

/**
 * Callable errors that are the server's fault. The rest (invalid-argument,
 * permission-denied, failed-precondition, not-found, resource-exhausted, ...) are
 * the deliberate refusals the callables answer with, not failures.
 */
const REPORTED_HTTPS_CODES = new Set([
  'internal',
  'unknown',
  'data-loss',
  'unavailable',
  'deadline-exceeded',
  'unimplemented',
]);

/** Cloud Functions freezes the instance after the response; flush before it. */
export const FLUSH_TIMEOUT_MS = 2000;

const ENVIRONMENTS: Record<string, string> = {
  'phoenix-cleanhouse': 'production',
  'regroup-e2e': 'staging',
};

type Env = Record<string, string | undefined>;

/** The Sentry.init options for this environment, or null when reporting stays off. */
export function sentryInitOptions(env: Env): Sentry.NodeOptions | null {
  const dsn = (env.SENTRY_DSN ?? '').trim();
  if (!dsn || env.FUNCTIONS_EMULATOR === 'true' || env.JEST_WORKER_ID !== undefined) {
    return null;
  }
  const project = env.GCLOUD_PROJECT ?? '';
  return {
    dsn,
    environment: ENVIRONMENTS[project] ?? (project || 'unknown'),
    release: env.SENTRY_RELEASE || undefined,
    defaultIntegrations: false,
    integrations: [
      Sentry.eventFiltersIntegration(),
      Sentry.functionToStringIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      // No contextLines: it ships source lines with each frame, and a line can
      // hold a literal. File, function and line number are enough to find it.
    ],
    sendDefaultPii: false,
    includeLocalVariables: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: dropBreadcrumb,
    beforeSend: (event) => scrubEvent(event, { allowedTagKeys: SENTRY_TAG_KEYS }),
  };
}

/** Called once from init.ts, before any function module loads. */
export function initErrorReporting(env: Env = process.env): boolean {
  const options = sentryInitOptions(env);
  if (!options) return false;
  try {
    Sentry.init(options);
    return true;
  } catch {
    // Every function loads this module first: reporting must never stop them.
    return false;
  }
}

function isHttpsError(err: unknown): err is Error & { code: string } {
  return (
    err instanceof Error &&
    typeof (err as { code?: unknown }).code === 'string' &&
    'httpErrorCode' in err
  );
}

/** Whether an error thrown by a handler of this kind is a failure worth reporting. */
export function shouldReport(kind: TriggerKind, err: unknown): boolean {
  if (kind === 'callable' && isHttpsError(err)) {
    return REPORTED_HTTPS_CODES.has(err.code);
  }
  return true;
}

function functionName(): string | undefined {
  return process.env.FUNCTION_TARGET || process.env.K_SERVICE || undefined;
}

/**
 * Sends one error and waits (at most FLUSH_TIMEOUT_MS) for it to leave. Never
 * throws. Tags must be non-personal: ids of events and handler names, never
 * names, emails, amounts or house details.
 */
export async function reportError(err: unknown, tags: Record<string, string> = {}): Promise<void> {
  if (!Sentry.isEnabled()) return;
  try {
    const name = functionName();
    Sentry.captureException(err, { tags: { ...(name ? { function: name } : {}), ...tags } });
    await Sentry.flush(FLUSH_TIMEOUT_MS);
  } catch {
    // Reporting must never change the function's outcome.
  }
}

type Handler = (...args: never[]) => unknown;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Wraps a trigger handler so an error it throws is reported, then rethrown
 * unchanged. Callable, scheduled and Firestore handlers are awaited by
 * firebase-functions, so they become async and the report is flushed before the
 * error propagates. An HTTP handler keeps its sync/async shape: a synchronous
 * throw stays synchronous (its report is sent without waiting), and a rejected
 * promise waits for the flush.
 */
export function withErrorReporting<H extends Handler>(kind: TriggerKind, handler: H): H {
  const report = (err: unknown): Promise<void> =>
    shouldReport(kind, err) ? reportError(err, { kind }) : Promise.resolve();

  if (kind !== 'http') {
    const wrapped = async function (this: unknown, ...args: Parameters<H>): Promise<unknown> {
      try {
        return await Reflect.apply(handler, this, args);
      } catch (err) {
        await report(err);
        throw err;
      }
    };
    return wrapped as unknown as H;
  }

  const wrapped = function (this: unknown, ...args: Parameters<H>): unknown {
    let result: unknown;
    try {
      result = Reflect.apply(handler, this, args);
    } catch (err) {
      void report(err);
      throw err;
    }
    if (!isThenable(result)) return result;
    return Promise.resolve(result).catch(async (err: unknown) => {
      await report(err);
      throw err;
    });
  };
  return wrapped as unknown as H;
}

/**
 * Wraps a firebase-functions trigger factory (onCall, onRequest, onSchedule,
 * onDocument*) so the handler it is given, always its last argument, goes
 * through withErrorReporting. The factory is looked up per call, so a Jest mock
 * of the underlying module is honoured whenever it is installed.
 */
export function wrapTriggerFactory<F extends Handler>(kind: TriggerKind, factory: () => F): F {
  const wrapped = (...args: unknown[]): unknown => {
    const last = args.length - 1;
    const handler = args[last];
    const passed =
      typeof handler === 'function'
        ? [...args.slice(0, last), withErrorReporting(kind, handler as Handler)]
        : args;
    return Reflect.apply(factory(), undefined, passed);
  };
  return wrapped as unknown as F;
}
