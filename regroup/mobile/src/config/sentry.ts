import type { ErrorEvent } from '@sentry/react-native';
import { e2eVariant } from './env';
import { dropBreadcrumb, dropTransaction, scrubMobileEvent } from './sentryPrivacy';

const SENTRY_DSN = 'https://d785dae671464fc3a3a4464c5e7876cc@sentry.io/4306202';

export type SentryOptions = {
  dsn: string | undefined;
  enabled: boolean;
  environment: string;
  sendDefaultPii: false;
  attachScreenshot: false;
  attachViewHierarchy: false;
  beforeSend: (event: ErrorEvent) => ErrorEvent;
  beforeBreadcrumb: () => null;
  maxBreadcrumbs: 0;
  enableNetworkBreadcrumbs: false;
  enableAutoPerformanceTracing: false;
  beforeSendTransaction: () => null;
  enableCaptureFailedRequests: false;
  enableLogs: false;
};

/**
 * Options for Sentry.init in App.tsx.
 *
 * The DSN is the production project, so e2e builds send nothing to it: their
 * crashes are often deliberate (an emulator build with no emulators running
 * stops with E2EEmulatorUnreachable). The e2e environment tag stays so that
 * an event that gets through anyway is recognisable. The DSN is withheld as
 * well, not only `enabled: false`: without one, neither the JS nor the native
 * SDK has anywhere to send.
 *
 * Dev builds (__DEV__) send nothing either, the same way (owner, 2026-12-02):
 * they run against production Firebase, so a developer's crash can carry real
 * residents' data. Only store and release builds report.
 *
 * Privacy (Sentry RN 8): no default PII (IP address, user identifiers), no
 * screenshots and no view hierarchy, since screens show residents' names,
 * recovery and payment details. Session replay is not configured (no replay
 * sample rates, no replay integration), so it stays off.
 *
 * S15: every event is rebuilt by an allowlist (./sentryPrivacy.ts, on the
 * scrubber shared with web and functions), so free text, extras, request URLs
 * and user fields never leave. No breadcrumbs at all, in JS or native:
 * console lines, fetch/XHR URLs, touches and navigation params can all hold a
 * resident's details, and maxBreadcrumbs 0 is the one setting that also reaches
 * the native SDKs (functions such as beforeBreadcrumb are stripped before
 * initNativeSdk). Tracing is off (no tracesSampleRate): transactions carry
 * route names, request URLs and span descriptions and skip beforeSend, so
 * beforeSendTransaction drops any that is started by hand. Sessions (crash-free
 * rates) stay on: they hold a release, status and an install id only.
 */
export const sentryOptions = (): SentryOptions => {
  const variant = e2eVariant();
  const reports = variant === null && !__DEV__;
  return {
    dsn: reports ? SENTRY_DSN : undefined,
    enabled: reports,
    environment: variant !== null ? `e2e-${variant}` : __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    beforeSend: scrubMobileEvent,
    beforeBreadcrumb: dropBreadcrumb,
    maxBreadcrumbs: 0,
    enableNetworkBreadcrumbs: false,
    enableAutoPerformanceTracing: false,
    beforeSendTransaction: dropTransaction,
    enableCaptureFailedRequests: false,
    enableLogs: false,
  };
};
