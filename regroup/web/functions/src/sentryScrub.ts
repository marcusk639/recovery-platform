/**
 * Privacy scrubber for every Sentry event Regroup's web, server and mobile code sends.
 *
 * Regroup is a sober-living product: residents' names, contact details,
 * addresses, recovery status and payment details must never reach Sentry
 * (repo CLAUDE.md, "Privacy"). This is an ALLOWLIST: the event is rebuilt from
 * the few fields needed to triage an error, so anything an SDK version, an
 * integration or a caller adds later is dropped unless it is listed here.
 *
 * Kept:    the error's type and (redacted) message, the stack frames' code
 *          location, level, environment, release, SDK name and version, the
 *          runtime, and tags whose key the caller allows.
 * Dropped: user, request (URL, headers, cookies, body), breadcrumbs, extra,
 *          every context but `runtime`, server_name, transaction, frame local
 *          variables, mechanism data, modules, debug_meta.
 * The mobile app's beforeSend (mobile/src/config/sentryPrivacy.ts) adds back a
 * few device facts and source-map debug ids on top of this.
 *
 * The same file lives in four packages, which share no code:
 *   regroup/functions/src/util/sentry/scrub.ts      (Cloud Functions)
 *   regroup/web/functions/src/sentryScrub.ts        (the SSR function)
 *   regroup/web/src/app/sentry/scrub.ts             (the browser app)
 *   regroup/mobile/src/config/sentryScrub.ts        (the mobile app)
 * regroup/functions/src/__tests__/util/sentryScrub.test.ts runs its tests
 * against all four, so a copy that drifts fails there. Keep the syntax TypeScript 3.8
 * (Angular 9) and the runtime ES2018 (no Object.fromEntries, no replaceAll).
 */

export interface ScrubOptions {
  /** Tag keys the caller sets itself; every other tag is dropped. */
  allowedTagKeys: string[];
}

type Json = { [key: string]: unknown };

const MAX_STRING = 500;
const MAX_TAG = 100;
// Input is cut to this before the rules run, so a huge message (a reflected
// payload) can't make the regexes take seconds; the output is cut to MAX_STRING.
const MAX_INPUT = MAX_STRING * 4;

// Order matters: tokens and URLs first, so the digit rules below never see
// half of a secret.
const REDACTIONS: Array<[RegExp, string]> = [
  // Stripe secret / restricted keys and webhook secrets.
  [/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+/g, '[stripe-key]'],
  [/\bwhsec_[A-Za-z0-9]+/g, '[stripe-key]'],
  // JWTs (Firebase ID tokens) and bearer credentials.
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]'],
  // A URL keeps its path; its query and fragment can carry tokens or emails.
  [/(https?:\/\/[^\s?#'"]*)[?#][^\s'"]*/g, '$1?[redacted]'],
  [/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}/g, '[email]'],
  // Bare high-entropy tokens (invitation and Connect refresh tokens, hex
  // digests), after emails so a long local part is redacted whole. Firestore
  // auto-ids are 20 characters and Stripe ids shorter, so those stay readable.
  [/(^|[^A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g, '$1[token]'],
  // Phone numbers and other long digit runs (card numbers, account numbers),
  // with or without separators. Stripe/Firestore ids mix letters into their
  // digits, so the boundaries leave them alone. No lookbehind: Safari before
  // 16.4 rejects it at parse time, which would stop the whole web bundle.
  [/(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, '[phone]'],
  [/(^|[^A-Za-z0-9_])\d(?:[\s-]?\d){6,}(?![A-Za-z0-9_])/g, '$1[number]'],
];

/**
 * Redacts emails, phone numbers, long digit runs, tokens, secrets and URL
 * queries. It cannot recognise a name or a street address: code must never put
 * one in an error message (repo CLAUDE.md, "Privacy").
 */
export function redactText(value: string): string {
  let out = value;
  if (out.length > MAX_INPUT) {
    // Cut at a space, so no email or token is split into an unrecognisable half.
    const space = out.lastIndexOf(' ', MAX_INPUT);
    out = out.slice(0, space > 0 ? space : MAX_INPUT);
  }
  for (const [pattern, replacement] of REDACTIONS) {
    out = out.replace(pattern, replacement);
  }
  return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING)}…` : out;
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

/** Copies only the listed keys whose value passes `keep`. */
function pick(source: Json, keys: string[], keep: (v: unknown) => boolean): Json {
  const out: Json = {};
  for (const key of keys) {
    if (keep(source[key])) {
      out[key] = source[key];
    }
  }
  return out;
}

function stripQuery(path: unknown): string | undefined {
  const s = str(path);
  return s === undefined ? undefined : s.split(/[?#]/)[0];
}

function scrubLines(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((line) => typeof line === 'string').map((line) => redactText(line));
}

function scrubFrame(frame: unknown): Json | undefined {
  if (!isObject(frame)) {
    return undefined;
  }
  const out: Json = {
    filename: stripQuery(frame.filename),
    abs_path: stripQuery(frame.abs_path),
    function: str(frame.function),
    module: str(frame.module),
    lineno: num(frame.lineno),
    colno: num(frame.colno),
    in_app: typeof frame.in_app === 'boolean' ? frame.in_app : undefined,
    // Source code around the line (Node contextLines only). Code, not data,
    // but redacted anyway in case a literal holds an address or a key.
    context_line:
      typeof frame.context_line === 'string' ? redactText(frame.context_line) : undefined,
    pre_context: scrubLines(frame.pre_context),
    post_context: scrubLines(frame.post_context),
  };
  return dropUndefined(out);
}

function dropUndefined(source: Json): Json {
  const out: Json = {};
  for (const key of Object.keys(source)) {
    if (source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

function scrubException(value: unknown): Json | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const mechanism = isObject(value.mechanism)
    ? pick(value.mechanism, ['type', 'handled', 'synthetic'], (v) => v !== undefined)
    : undefined;
  const stacktrace =
    isObject(value.stacktrace) && Array.isArray(value.stacktrace.frames)
      ? {
          frames: value.stacktrace.frames
            .map(scrubFrame)
            .filter((f: Json | undefined) => f !== undefined),
        }
      : undefined;
  return dropUndefined({
    type: typeof value.type === 'string' ? redactText(value.type) : undefined,
    value: typeof value.value === 'string' ? redactText(value.value) : undefined,
    mechanism,
    stacktrace,
  });
}

function scrubTags(tags: unknown, allowed: string[]): Json | undefined {
  if (!isObject(tags)) {
    return undefined;
  }
  const out: Json = {};
  for (const key of allowed) {
    const v = tags[key];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[key] = redactText(String(v)).slice(0, MAX_TAG);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function scrubContexts(contexts: unknown): Json | undefined {
  if (!isObject(contexts) || !isObject(contexts.runtime)) {
    return undefined;
  }
  return { runtime: pick(contexts.runtime, ['name', 'version'], (v) => typeof v === 'string') };
}

/**
 * Returns a new event holding only the allowlisted fields. `T` is the SDK's
 * own event type; the result is structurally a subset of it.
 */
export function scrubEvent<T extends object>(event: T, options: ScrubOptions): T {
  const e = event as unknown as Json;
  const exception =
    isObject(e.exception) && Array.isArray(e.exception.values)
      ? {
          values: e.exception.values
            .map(scrubException)
            .filter((v: Json | undefined) => v !== undefined),
        }
      : undefined;
  const sdk = isObject(e.sdk)
    ? pick(e.sdk, ['name', 'version'], (v) => typeof v === 'string')
    : undefined;
  const out = dropUndefined({
    event_id: str(e.event_id),
    timestamp: num(e.timestamp),
    platform: str(e.platform),
    level: str(e.level),
    logger: str(e.logger),
    environment: str(e.environment),
    release: str(e.release),
    dist: str(e.dist),
    sdk,
    exception,
    message: typeof e.message === 'string' ? redactText(e.message) : undefined,
    fingerprint: Array.isArray(e.fingerprint)
      ? e.fingerprint.filter((f) => typeof f === 'string').map((f) => redactText(f))
      : undefined,
    tags: scrubTags(e.tags, options.allowedTagKeys),
    contexts: scrubContexts(e.contexts),
  });
  return out as unknown as T;
}

/** For `beforeBreadcrumb`: no breadcrumb is ever kept (they hold URLs, UI text, logs). */
export function dropBreadcrumb(): null {
  return null;
}
