/**
 * The Sentry privacy scrubber (S11). The same file lives in three packages
 * (see the header of util/sentry/scrub.ts); every test here runs against each
 * copy, so a copy that drifts or loses a rule fails.
 */
import * as path from 'path';

type ScrubModule = typeof import('../../util/sentry/scrub');

const REGROUP = path.resolve(__dirname, '../../../..');
const COPIES: Array<[string, string]> = [
  ['functions', path.join(REGROUP, 'functions/src/util/sentry/scrub.ts')],
  ['web/functions (SSR)', path.join(REGROUP, 'web/functions/src/sentryScrub.ts')],
  ['web (browser)', path.join(REGROUP, 'web/src/app/sentry/scrub.ts')],
  ['mobile', path.join(REGROUP, 'mobile/src/config/sentryScrub.ts')],
];

const TAGS = { allowedTagKeys: ['kind', 'function'] };

/** An event as an SDK would hand it to beforeSend, full of what must not leave. */
function fullEvent(): Record<string, unknown> {
  return {
    event_id: 'abc123',
    timestamp: 1764400000,
    platform: 'node',
    level: 'error',
    environment: 'production',
    release: 'regroup@1.0.0',
    server_name: 'localhost-instance-7',
    transaction: '/my-account?email=jane@example.com',
    sdk: { name: 'sentry.javascript.node', version: '10.77.1', integrations: ['Http'] },
    user: { id: 'uid-1', email: 'jane@example.com', username: 'Jane Doe', ip_address: '1.2.3.4' },
    request: {
      url: 'https://regroup-app.com/invite?token=secret',
      method: 'POST',
      headers: { cookie: 'session=1', authorization: 'Bearer abc' },
      cookies: { session: '1' },
      data: { email: 'jane@example.com', phone: '555-123-4567' },
      query_string: 'token=secret',
    },
    breadcrumbs: [{ category: 'console', message: 'guest Jane Doe at 12 Elm St' }],
    extra: {
      stripe: { object: 'customer', email: 'jane@example.com', name: 'Jane Doe' },
      firestore: { firstName: 'Jane', recoveryStatus: 'phase 2', address: '12 Elm St' },
    },
    contexts: {
      runtime: { name: 'node', version: 'v22.0.0', raw: 'x' },
      device: { model: 'Pixel' },
      culture: { timezone: 'America/Denver' },
      stripe: { payment_intent: 'pi_123', receipt_email: 'jane@example.com' },
    },
    modules: { stripe: '20.3.1' },
    debug_meta: { images: [] },
    tags: { kind: 'callable', function: 'createPaymentIntent', email: 'jane@example.com' },
    fingerprint: ['{{ default }}'],
    exception: {
      values: [
        {
          type: 'Error',
          value: 'No guest for jane@example.com (555) 123-4567 card 4242 4242 4242 4242',
          mechanism: { type: 'generic', handled: false, data: { function: 'x' } },
          stacktrace: {
            frames: [
              {
                filename: 'https://regroup-app.com/main.js?v=1',
                function: 'pay',
                lineno: 10,
                colno: 4,
                in_app: true,
                vars: { guest: { name: 'Jane Doe', email: 'jane@example.com' } },
                context_line: 'const key = "sk_live_abc123";',
              },
            ],
          },
        },
      ],
    },
  };
}

describe.each(COPIES)('Sentry scrubber copy: %s', (_label, file) => {
  const mod = require(file) as ScrubModule;
  const scrubbed = mod.scrubEvent<Record<string, unknown>>(fullEvent(), TAGS);
  const text = JSON.stringify(scrubbed);

  it('drops user, request, breadcrumbs, extra, modules and server name', () => {
    for (const key of [
      'user',
      'request',
      'breadcrumbs',
      'extra',
      'modules',
      'debug_meta',
      'server_name',
      'transaction',
    ]) {
      expect(scrubbed).not.toHaveProperty(key);
    }
  });

  it('keeps only the runtime context, and only its name and version', () => {
    expect(scrubbed.contexts).toEqual({ runtime: { name: 'node', version: 'v22.0.0' } });
  });

  it('keeps only allowed tags', () => {
    expect(scrubbed.tags).toEqual({ kind: 'callable', function: 'createPaymentIntent' });
  });

  it('leaves no email, phone, name, address, recovery status, card or secret anywhere', () => {
    for (const needle of [
      'jane@example.com',
      '555',
      '4242',
      'Jane',
      'Elm St',
      'phase 2',
      'sk_live_abc123',
      'token=secret',
      'pi_123',
      'cookie',
      'Bearer abc',
      '1.2.3.4',
    ]) {
      expect(text).not.toContain(needle);
    }
  });

  it('keeps what triage needs: type, redacted message, code location', () => {
    const exception = (scrubbed.exception as { values: Array<Record<string, unknown>> }).values[0];
    expect(exception.type).toBe('Error');
    expect(exception.value).toBe('No guest for [email] [phone] card [number]');
    expect(exception.mechanism).toEqual({ type: 'generic', handled: false });
    const frame = (exception.stacktrace as { frames: Array<Record<string, unknown>> }).frames[0];
    expect(frame).toEqual({
      filename: 'https://regroup-app.com/main.js',
      function: 'pay',
      lineno: 10,
      colno: 4,
      in_app: true,
      context_line: 'const key = "[stripe-key]";',
    });
    expect(scrubbed).toMatchObject({
      event_id: 'abc123',
      level: 'error',
      environment: 'production',
      release: 'regroup@1.0.0',
      sdk: { name: 'sentry.javascript.node', version: '10.77.1' },
      fingerprint: ['{{ default }}'],
    });
  });

  it('redacts tokens, URL queries and long digit runs but leaves Stripe and Firestore ids', () => {
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1In0.c2lnbmF0dXJl';
    expect(mod.redactText(`token ${jwt}`)).toBe('token [token]');
    expect(mod.redactText('GET https://x.test/a/b?email=a@b.co#t')).toBe(
      'GET https://x.test/a/b?[redacted]',
    );
    expect(mod.redactText('whsec_abc and rk_test_9')).toBe('[stripe-key] and [stripe-key]');
    expect(mod.redactText('+1 555 123 4567')).toBe('[phone]');
    expect(mod.redactText('acct 000123456789')).toBe('acct [number]');
    expect(mod.redactText('No such customer: cus_P5x8Qw2 for house h1A2b3C4d5E6')).toBe(
      'No such customer: cus_P5x8Qw2 for house h1A2b3C4d5E6',
    );
  });

  it('truncates very long messages', () => {
    expect(mod.redactText('a b'.repeat(2000)).length).toBeLessThanOrEqual(501);
  });

  it('stays fast on huge input (no quadratic blow-up before the cut)', () => {
    for (const input of ['1'.repeat(100_000), 'a.'.repeat(50_000), 'x'.repeat(100_000)]) {
      const started = Date.now();
      mod.redactText(input);
      expect(Date.now() - started).toBeLessThan(250);
    }
  });

  it('cuts huge input at a space, so an email at the cut is not left half-redacted', () => {
    const input = `${'word '.repeat(399)}jane.doe@example.com ${'x '.repeat(5000)}`;
    expect(mod.redactText(input)).not.toContain('jane');
  });

  it('redacts bare high-entropy tokens but not Firestore or Stripe ids', () => {
    const hex = 'a3f9'.repeat(16);
    const b64 = 'Zm9vYmFyYmF6cXV4_-'.repeat(3);
    expect(mod.redactText(`invite ${hex} refresh ${b64}`)).toBe('invite [token] refresh [token]');
    expect(mod.redactText('houses/Ab3dE5gH7jK9mN1pQ3sT/guests/x and pi_3Nx8Qw2LkZ')).toBe(
      'houses/Ab3dE5gH7jK9mN1pQ3sT/guests/x and pi_3Nx8Qw2LkZ',
    );
  });

  it('never keeps a breadcrumb', () => {
    expect(mod.dropBreadcrumb()).toBeNull();
  });

  it('does not change the event it was given', () => {
    const event = fullEvent();
    mod.scrubEvent(event, TAGS);
    expect(event).toEqual(fullEvent());
  });

  it('copes with an event with nothing in it', () => {
    expect(mod.scrubEvent({}, TAGS)).toEqual({});
  });
});
