/**
 * Mobile Sentry privacy (launch-readiness S15). Before this, Sentry.init kept
 * the SDK defaults: console, fetch/XHR and navigation breadcrumbs, 20% tracing
 * and no beforeSend, so a crash report could carry residents' names, emails,
 * Firestore paths and query strings. Each guard below has its own test, so
 * removing any one of them fails here.
 */
import { MOBILE_TAG_KEYS, scrubMobileEvent } from '../sentryPrivacy';

const loadOptions = () => {
  jest.resetModules();
  delete process.env.E2E_VARIANT;
  return (require('../sentry') as typeof import('../sentry')).sentryOptions();
};

/** A JS event as the RN SDK hands it to beforeSend, full of what must not leave. */
function rnEvent(): Record<string, unknown> {
  return {
    event_id: 'e1',
    timestamp: 1764400000,
    platform: 'javascript',
    level: 'error',
    environment: 'production',
    release: 'com.regroup.app@1.54+120',
    dist: '120',
    sdk: { name: 'sentry.javascript.react-native', version: '8.33.0', integrations: ['Breadcrumbs'] },
    user: { id: 'uid-1', email: 'jane@example.com', username: 'Jane Doe', ip_address: '1.2.3.4' },
    request: {
      url: 'https://firestore.googleapis.com/v1/projects/phoenix-cleanhouse/databases/(default)/documents/guests/G1?key=AIzaKey',
      headers: { 'User-Agent': 'Regroup/1.54' },
    },
    breadcrumbs: [
      { category: 'console', message: 'guest Jane Doe jane@example.com relapse notes' },
      {
        category: 'fetch',
        data: { url: 'https://us-central1-phoenix-cleanhouse.cloudfunctions.net/x?email=jane@example.com' },
      },
      { category: 'navigation', data: { from: 'GuestList', to: 'GuestDetail', params: { name: 'Jane' } } },
    ],
    extra: { message: 'OrgSetup: Jane Doe failed', guest: { firstName: 'Jane', phase: 'phase 2' } },
    contexts: {
      trace: { trace_id: 't', span_id: 's' },
      device: { name: "Jane's iPhone", model: 'iPhone15,2', family: 'iOS', simulator: false, memory_size: 1 },
      os: { name: 'iOS', version: '18.1', build: '22B83', kernel_version: 'Darwin' },
      app: { app_version: '1.54', app_build: '120', device_app_hash: 'h', app_name: 'Regroup' },
      react_native_context: { js_engine: 'hermes', react_native_version: '0.88.1', fabric: true },
      culture: { timezone: 'America/Denver', locale: 'en_US' },
      runtime: { name: 'hermes', version: '0.12' },
    },
    tags: { 'event.origin': 'javascript', context: 'OrgSetup: jane@example.com', email: 'jane@example.com' },
    exception: {
      values: [
        {
          type: 'FirebaseError',
          value:
            'No guest jane@example.com (555) 123-4567 at https://regroup-app.com/invite?token=secret',
          mechanism: { type: 'onerror', handled: false, data: { x: 1 } },
          stacktrace: {
            frames: [
              {
                filename: 'app:///index.android.bundle',
                function: 'removeGuest',
                lineno: 1,
                colno: 4021,
                in_app: true,
                vars: { guest: { name: 'Jane Doe' } },
              },
            ],
          },
        },
      ],
    },
  };
}

describe('scrubMobileEvent', () => {
  const scrubbed = scrubMobileEvent(rnEvent());
  const text = JSON.stringify(scrubbed);

  // The names here sit in fields that are dropped (user, extra, breadcrumbs,
  // device name). A name inside the error message itself can't be detected:
  // code must never put one there (repo AGENTS.md, "Privacy").
  it('drops the fields that hold names; redacts emails, phones, URLs and queries', () => {
    for (const needle of [
      'Jane',
      'jane@example.com',
      '555',
      'relapse',
      'phase 2',
      'firestore.googleapis.com',
      'key=AIzaKey',
      'token=secret',
      'email=',
      'GuestDetail',
      '1.2.3.4',
      'User-Agent',
      'America/Denver',
    ]) {
      expect(text).not.toContain(needle);
    }
    for (const key of ['user', 'request', 'breadcrumbs', 'extra']) {
      expect(scrubbed).not.toHaveProperty(key);
    }
  });

  it('keeps the error type, the redacted message and the stack location', () => {
    const exception = (scrubbed.exception as { values: Array<Record<string, unknown>> }).values[0];
    expect(exception.type).toBe('FirebaseError');
    expect(exception.value).toBe('No guest [email] [phone] at https://regroup-app.com/invite?[redacted]');
    expect(exception.stacktrace).toEqual({
      frames: [
        {
          filename: 'app:///index.android.bundle',
          function: 'removeGuest',
          lineno: 1,
          colno: 4021,
          in_app: true,
        },
      ],
    });
    expect(scrubbed).toMatchObject({
      release: 'com.regroup.app@1.54+120',
      dist: '120',
      environment: 'production',
      level: 'error',
    });
  });

  it('keeps only the allowed tags, redacted', () => {
    expect(scrubbed.tags).toEqual({ 'event.origin': 'javascript', context: 'OrgSetup: [email]' });
    expect(MOBILE_TAG_KEYS).not.toContain('email');
  });

  it('keeps OS, device model, app version and RN info, and no device name or locale', () => {
    expect(scrubbed.contexts).toEqual({
      runtime: { name: 'hermes', version: '0.12' },
      device: { model: 'iPhone15,2', family: 'iOS', simulator: false },
      os: { name: 'iOS', version: '18.1', build: '22B83' },
      app: { app_version: '1.54', app_build: '120' },
      react_native_context: { js_engine: 'hermes', react_native_version: '0.88.1', fabric: true },
    });
  });

  it('drops a device field longer than 64 characters', () => {
    const event = rnEvent();
    (event.contexts as { device: Record<string, unknown> }).device.model = `Jane ${'x'.repeat(60)}`;
    const contexts = scrubMobileEvent(event).contexts as { device: Record<string, unknown> };
    expect(contexts.device).toEqual({ family: 'iOS', simulator: false });
  });

  it('keeps source-map debug ids and nothing else from debug_meta', () => {
    const id = '0d6c4a1e-5b2f-4c3d-9e8f-1a2b3c4d5e6f';
    const event = {
      ...rnEvent(),
      debug_meta: {
        images: [
          { type: 'sourcemap', code_file: 'app:///index.android.bundle?x=1', debug_id: id, extra: 'Jane' },
          { type: 'sourcemap', code_file: 'app:///a.bundle', debug_id: 'jane@example.com' },
          { type: 'macho', code_file: '/Users/jane/Library/x', debug_id: id },
        ],
      },
    };
    expect(scrubMobileEvent(event).debug_meta).toEqual({
      images: [{ type: 'sourcemap', code_file: 'app:///index.android.bundle', debug_id: id }],
    });
    expect(scrubMobileEvent(rnEvent())).not.toHaveProperty('debug_meta');
  });

  it('does not change the event it was given', () => {
    const event = rnEvent();
    scrubMobileEvent(event);
    expect(event).toEqual(rnEvent());
  });
});

describe('sentryOptions privacy guards', () => {
  const options = loadOptions() as Record<string, unknown> & {
    beforeSend: (e: unknown, hint: unknown) => unknown;
    beforeBreadcrumb: (b: unknown, hint?: unknown) => unknown;
    beforeSendTransaction: (e: unknown, hint: unknown) => unknown;
  };

  it('scrubs every error event in beforeSend', () => {
    expect(options.beforeSend(rnEvent(), {})).toEqual(scrubMobileEvent(rnEvent()));
  });

  it('drops every breadcrumb, navigation included, in beforeBreadcrumb', () => {
    for (const crumb of rnEvent().breadcrumbs as unknown[]) {
      expect(options.beforeBreadcrumb(crumb)).toBeNull();
    }
  });

  it('keeps no breadcrumbs in JS or native', () => {
    // maxBreadcrumbs reaches the native SDKs too (beforeBreadcrumb does not:
    // functions are stripped before initNativeSdk).
    expect(options.maxBreadcrumbs).toBe(0);
    expect(options.enableNetworkBreadcrumbs).toBe(false);
  });

  it('turns tracing off and drops any transaction that is sent anyway', () => {
    expect(options).not.toHaveProperty('tracesSampleRate');
    expect(options).not.toHaveProperty('tracesSampler');
    expect(options.enableAutoPerformanceTracing).toBe(false);
    expect(options.beforeSendTransaction({ type: 'transaction', transaction: 'GuestDetail' }, {})).toBeNull();
  });

  it('sends no failed-request events and no logs', () => {
    expect(options.enableCaptureFailedRequests).toBe(false);
    expect(options.enableLogs).toBe(false);
  });
});
