/**
 * Sentry for the `ssr` function (launch-readiness S11).
 *
 * Off unless SENTRY_DSN is set (plain env var, from functions/.env.<projectId>;
 * not a param, so a non-interactive deploy never prompts for it), and off in
 * the Functions emulator. It reports the two failures this function itself
 * handles: a render that threw and a render past its deadline. Errors inside
 * the Angular render are the Angular app's (src/app/sentry/), which reports
 * from the browser only.
 *
 * Mirrors regroup/functions/src/util/sentry/reporting.ts (packages share no
 * code): the light SDK with no default integrations, no PII, no breadcrumbs,
 * and every event rebuilt by the allowlist in ./sentryScrub.ts. The request
 * (URL, headers, cookies) is never attached.
 */
import * as Sentry from '@sentry/node-core/light';
import { dropBreadcrumb, scrubEvent } from './sentryScrub';

const TAG_KEYS = ['kind', 'function', 'reason'];
const FLUSH_TIMEOUT_MS = 2000;
const ENVIRONMENTS: Record<string, string> = {
  'phoenix-cleanhouse': 'production',
  'regroup-e2e': 'staging',
};

/** Initializes Sentry when this environment reports; returns whether it does. */
export function initSsrErrorReporting(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const dsn = (env.SENTRY_DSN ?? '').trim();
  if (!dsn || env.FUNCTIONS_EMULATOR === 'true') return false;
  const project = env.GCLOUD_PROJECT ?? '';
  try {
    Sentry.init({
      dsn,
      environment: ENVIRONMENTS[project] ?? (project || 'unknown'),
      release: env.SENTRY_RELEASE || undefined,
      defaultIntegrations: false,
      integrations: [
        Sentry.eventFiltersIntegration(),
        Sentry.functionToStringIntegration(),
        Sentry.linkedErrorsIntegration(),
        Sentry.dedupeIntegration(),
      ],
      sendDefaultPii: false,
      includeLocalVariables: false,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: dropBreadcrumb,
      beforeSend: (event) => scrubEvent(event, { allowedTagKeys: TAG_KEYS }),
    });
    return true;
  } catch {
    // Reporting must never stop the site from rendering.
    return false;
  }
}

/**
 * Reports one SSR failure and waits (at most 2 s) for it to leave, since Cloud
 * Functions may freeze the instance once the response is sent. Never rejects.
 */
export async function reportSsrFailure(err: unknown, reason: string): Promise<void> {
  if (!Sentry.isEnabled()) return;
  try {
    Sentry.captureException(err, { tags: { kind: 'ssr', function: 'ssr', reason } });
    await Sentry.flush(FLUSH_TIMEOUT_MS);
  } catch {
    // Reporting never changes the response.
  }
}
