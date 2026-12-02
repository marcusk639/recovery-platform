/**
 * What the mobile app lets Sentry send (launch-readiness S15).
 *
 * Every JS event is rebuilt by the shared allowlist scrubber (./sentryScrub.ts,
 * the same file as the web and functions copies from S11): no user, request,
 * breadcrumbs, extra or local variables; emails, phones, digit runs, tokens and
 * URL queries redacted. On top of it the app keeps a few device facts that
 * mobile triage needs and that identify nobody: OS name and version, device
 * model and family, app version and build, and the React Native engine info.
 * Never the device name (often the owner's name), locale, time zone or memory.
 *
 * Native crashes, ANRs and app hangs are captured by the native SDKs and never
 * pass through JS beforeSend. They carry native stacks and device context, and
 * no breadcrumbs (maxBreadcrumbs 0 reaches the native SDKs; see ./sentry.ts).
 */
import { dropBreadcrumb, scrubEvent } from './sentryScrub';

export { dropBreadcrumb };

/**
 * Tags kept on an event. `event.origin`, `event.environment` and `hermes` are
 * set by the SDK; `context` by logException (src/util/logging.ts); `reason` by
 * finishOperatorSetup. Every value is redacted and cut to 100 characters.
 */
export const MOBILE_TAG_KEYS = ['event.origin', 'event.environment', 'hermes', 'context', 'reason'];

const MOBILE_CONTEXT_FIELDS: Record<string, string[]> = {
  os: ['name', 'version', 'build'],
  device: ['family', 'model', 'simulator'],
  app: ['app_version', 'app_build'],
  react_native_context: ['js_engine', 'react_native_version', 'hermes_version', 'turbo_module', 'fabric', 'expo'],
};

type Json = { [key: string]: unknown };

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isShortPrimitive = (value: unknown): boolean =>
  typeof value === 'boolean' ||
  typeof value === 'number' ||
  (typeof value === 'string' && value.length <= 64);

function mobileContexts(contexts: unknown): Json {
  const out: Json = {};
  if (!isObject(contexts)) {
    return out;
  }
  for (const name of Object.keys(MOBILE_CONTEXT_FIELDS)) {
    const source = contexts[name];
    if (!isObject(source)) {
      continue;
    }
    const kept: Json = {};
    for (const field of MOBILE_CONTEXT_FIELDS[name]) {
      if (isShortPrimitive(source[field])) {
        kept[field] = source[field];
      }
    }
    if (Object.keys(kept).length > 0) {
      out[name] = kept;
    }
  }
  return out;
}

/** beforeSend: a new event holding only the allowlisted fields. */
export function scrubMobileEvent<T extends object>(event: T): T {
  const scrubbed = scrubEvent(event, { allowedTagKeys: MOBILE_TAG_KEYS }) as unknown as Json;
  const contexts = {
    ...(isObject(scrubbed.contexts) ? scrubbed.contexts : {}),
    ...mobileContexts((event as unknown as Json).contexts),
  };
  if (Object.keys(contexts).length > 0) {
    scrubbed.contexts = contexts;
  }
  return scrubbed as unknown as T;
}

/** beforeSendTransaction: tracing is off; anything sent anyway is dropped. */
export function dropTransaction(): null {
  return null;
}
