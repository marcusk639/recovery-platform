/**
 * The real @sentry/react-native SDK (jest.setup.js mocks it everywhere else),
 * initialised with the app's options and a transport that records envelopes
 * instead of sending them. The native layer is off (no native module in Jest),
 * so this covers the JS events: logException, unhandled JS errors and promise
 * rejections. Before S15 the same run sent the console line below as a
 * breadcrumb, the logException message as extra.message, the email in the
 * exception text and a request block.
 */
import { sentryOptions } from '../sentry';

type Envelope = [Record<string, unknown>, Array<[{ type: string }, Record<string, unknown>]>];

const Real = jest.requireActual('@sentry/react-native') as typeof import('@sentry/react-native');

describe('Sentry SDK with the app options', () => {
  const sent: Envelope[] = [];

  beforeAll(() => {
    delete process.env.E2E_VARIANT;
    Real.init({
      ...sentryOptions(),
      // Tracing on here only, so the transaction test proves
      // beforeSendTransaction rather than an unsampled span.
      tracesSampleRate: 1,
      // Jest runs with __DEV__ true, which turns reporting off in the app.
      enabled: true,
      dsn: 'https://key@o0.ingest.sentry.io/1',
      enableNative: false,
      transport: () => ({
        send: async (envelope: unknown) => {
          sent.push(envelope as Envelope);
          return {};
        },
        flush: async () => true,
      }),
    });
  });

  afterAll(async () => {
    await Real.close();
  });

  const items = (type: string) =>
    sent.flatMap(([, entries]) => entries.filter(([header]) => header.type === type).map(([, body]) => body));

  it('sends a scrubbed event: no breadcrumb, extra, request, name or email', async () => {
    console.log('guest Jane Doe jane@example.com at houses/Ab3dE5gH7jK9mN1pQ3sT');
    Real.addBreadcrumb({ category: 'navigation', data: { to: 'GuestDetail', params: { name: 'Jane' } } });
    Real.captureException(new TypeError('No guest jane@example.com at https://x.test/a?token=secret'), {
      tags: { context: 'removeGuest' },
      extra: { message: 'OrgSetup: Jane Doe failed' },
    });
    await Real.flush();

    const events = items('event');
    expect(events).toHaveLength(1);
    const event = events[0];
    for (const key of ['breadcrumbs', 'extra', 'request', 'user']) {
      expect(event).not.toHaveProperty(key);
    }
    const text = JSON.stringify(sent);
    for (const needle of ['jane@example.com', 'Jane', 'Doe', 'token=secret', 'GuestDetail', 'OrgSetup']) {
      expect(text).not.toContain(needle);
    }

    const exception = (event.exception as { values: Array<Record<string, unknown>> }).values[0];
    expect(exception.type).toBe('TypeError');
    expect(exception.value).toBe('No guest [email] at https://x.test/a?[redacted]');
    const frames = (exception.stacktrace as { frames: Array<Record<string, unknown>> }).frames;
    expect(frames.some((f) => typeof f.function === 'string' && typeof f.lineno === 'number')).toBe(true);
  });

  it('sends no transaction', async () => {
    Real.startSpan({ name: 'GuestDetail jane@example.com', forceTransaction: true }, () => undefined);
    await Real.flush();
    expect(items('transaction')).toHaveLength(0);
  });
});
