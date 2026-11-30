/**
 * Sentry reporting for the Cloud Functions (S11): when it is on, what a
 * wrapped trigger reports, that the function's outcome never changes, and,
 * through a real Sentry client, what actually leaves the process.
 */
import * as Sentry from '@sentry/node-core/light';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  initErrorReporting,
  reportError,
  sentryInitOptions,
  shouldReport,
  withErrorReporting,
  wrapTriggerFactory,
} from '../../util/sentry/reporting';

const PROD = {
  SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
  GCLOUD_PROJECT: 'phoenix-cleanhouse',
};

type Envelope = [unknown, Array<[{ type: string }, Record<string, unknown>]>];
let sent: Envelope[] = [];

/** A real client whose transport records envelopes instead of sending them. */
function startRecordingClient(): void {
  const options = sentryInitOptions(PROD);
  if (!options) throw new Error('expected options');
  Sentry.init({
    ...options,
    transport: () => ({
      send: async (envelope: unknown) => {
        sent.push(envelope as Envelope);
        return {};
      },
      flush: async () => true,
    }),
  });
}

function sentEvents(): Array<Record<string, unknown>> {
  return sent.flatMap(([, items]) =>
    items.filter(([header]) => header.type === 'event').map(([, payload]) => payload),
  );
}

async function stopClient(): Promise<void> {
  await Sentry.close(100);
  Sentry.getCurrentScope().setClient(undefined);
}

describe('sentryInitOptions: when reporting is on', () => {
  it('is off without a DSN, with an empty one, in the emulator and under Jest', () => {
    expect(sentryInitOptions({})).toBeNull();
    expect(sentryInitOptions({ ...PROD, SENTRY_DSN: '  ' })).toBeNull();
    expect(sentryInitOptions({ ...PROD, FUNCTIONS_EMULATOR: 'true' })).toBeNull();
    expect(sentryInitOptions({ ...PROD, JEST_WORKER_ID: '1' })).toBeNull();
    expect(initErrorReporting({ ...PROD, JEST_WORKER_ID: '1' })).toBe(false);
    expect(Sentry.isEnabled()).toBe(false);
  });

  it('names the environment after the project', () => {
    expect(sentryInitOptions(PROD)?.environment).toBe('production');
    expect(sentryInitOptions({ ...PROD, GCLOUD_PROJECT: 'regroup-e2e' })?.environment).toBe(
      'staging',
    );
    expect(sentryInitOptions({ ...PROD, GCLOUD_PROJECT: 'other' })?.environment).toBe('other');
  });

  it('turns off default PII, default integrations, breadcrumbs and local variables', () => {
    const options = sentryInitOptions(PROD);
    expect(options).toMatchObject({
      sendDefaultPii: false,
      defaultIntegrations: false,
      includeLocalVariables: false,
      maxBreadcrumbs: 0,
    });
    const names = (options?.integrations as Array<{ name: string }>).map((i) => i.name).sort();
    expect(names).toEqual(
      ['Dedupe', 'EventFilters', 'FunctionToString', 'LinkedErrors'].sort(),
    );
    expect(options?.tracesSampleRate).toBeUndefined();
  });
});

describe('shouldReport', () => {
  it('reports server faults from callables, not their deliberate refusals', () => {
    expect(shouldReport('callable', new HttpsError('internal', 'x'))).toBe(true);
    expect(shouldReport('callable', new HttpsError('unavailable', 'x'))).toBe(true);
    for (const code of [
      'invalid-argument',
      'permission-denied',
      'failed-precondition',
      'not-found',
      'unauthenticated',
      'resource-exhausted',
      'already-exists',
      'aborted',
    ] as const) {
      expect(shouldReport('callable', new HttpsError(code, 'x'))).toBe(false);
    }
    expect(shouldReport('callable', new Error('boom'))).toBe(true);
  });

  it('reports every error from other trigger kinds', () => {
    expect(shouldReport('firestore', new HttpsError('not-found', 'x'))).toBe(true);
    expect(shouldReport('scheduled', 'a string')).toBe(true);
  });
});

describe('withErrorReporting when reporting is off', () => {
  it('returns what the handler returns and rethrows the same error', async () => {
    const ok = withErrorReporting('callable', async (n: number) => n * 2);
    await expect(ok(21)).resolves.toBe(42);
    const err = new HttpsError('internal', 'boom');
    const bad = withErrorReporting('callable', async () => {
      throw err;
    });
    await expect(bad()).rejects.toBe(err);
  });

  it('keeps an HTTP handler synchronous', () => {
    const value = withErrorReporting('http', () => 'done');
    expect(value()).toBe('done');
    const err = new Error('sync');
    const throws = withErrorReporting('http', () => {
      throw err;
    });
    expect(() => throws()).toThrow(err);
  });
});

describe('wrapTriggerFactory', () => {
  it('hands the factory its options unchanged and a wrapped last-argument handler', async () => {
    const factory = jest.fn((_opts: unknown, handler: (x: number) => Promise<number>) => ({
      run: handler,
    }));
    const wrapped = wrapTriggerFactory('callable', () => factory);
    const handler = async (x: number) => x + 1;
    const opts = { region: 'us-central1' };
    const fn = wrapped(opts, handler);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory.mock.calls[0][0]).toBe(opts);
    expect(factory.mock.calls[0][1]).not.toBe(handler);
    await expect(fn.run(1)).resolves.toBe(2);
  });

  it('passes the arguments through untouched when the last one is not a handler', () => {
    const factory = jest.fn((..._args: unknown[]) => 'made');
    const wrapped = wrapTriggerFactory('scheduled', () => factory);
    expect(wrapped('every 5 minutes')).toBe('made');
    expect(factory).toHaveBeenCalledWith('every 5 minutes');
  });
});

describe('with a recording Sentry client', () => {
  beforeEach(() => {
    sent = [];
    startRecordingClient();
  });
  afterEach(stopClient);

  it('reports a callable failure, flushed before the error propagates, then rethrows it', async () => {
    const err = new Error('Stripe failed for jane@example.com');
    const handler = withErrorReporting('callable', async () => {
      throw err;
    });
    await expect(handler()).rejects.toBe(err);
    const [event] = sentEvents();
    expect(event).toBeDefined();
    expect(JSON.stringify(event)).not.toContain('jane@example.com');
    expect(event.tags).toEqual({ kind: 'callable' });
    expect(event.environment).toBe('production');
  });

  it('does not report a deliberate callable refusal', async () => {
    const handler = withErrorReporting('callable', async () => {
      throw new HttpsError('permission-denied', 'no');
    });
    await expect(handler()).rejects.toBeInstanceOf(HttpsError);
    expect(sentEvents()).toHaveLength(0);
  });

  it('reports a rejected HTTP handler and a Firestore trigger failure', async () => {
    const http = withErrorReporting('http', async () => {
      throw new Error('http down');
    });
    await expect(http()).rejects.toThrow('http down');
    const trigger = withErrorReporting('firestore', async () => {
      throw new Error('trigger down');
    });
    await expect(trigger()).rejects.toThrow('trigger down');
    const values = sentEvents().map(
      (e) => (e.exception as { values: Array<{ value: string }> }).values[0].value,
    );
    expect(values).toEqual(['http down', 'trigger down']);
  });

  it('sends nothing personal even when the scope carries a user, extras and breadcrumbs', async () => {
    Sentry.setUser({ id: 'uid-1', email: 'jane@example.com', username: 'Jane Doe' });
    Sentry.setExtra('guest', { name: 'Jane Doe', address: '12 Elm St' });
    Sentry.setContext('stripe', { receipt_email: 'jane@example.com' });
    Sentry.addBreadcrumb({ message: 'Jane Doe paid rent' });
    const err = Object.assign(new Error('payment failed'), {
      raw: { customer_email: 'jane@example.com' },
    });
    await reportError(err, { kind: 'webhook', handler: 'stripeWebhook', eventType: 'x.y' });
    const [event] = sentEvents();
    const text = JSON.stringify(event);
    for (const needle of ['jane@example.com', 'Jane', 'Elm St', 'uid-1']) {
      expect(text).not.toContain(needle);
    }
    expect(event).not.toHaveProperty('user');
    expect(event).not.toHaveProperty('extra');
    expect(event).not.toHaveProperty('breadcrumbs');
    expect(event.tags).toEqual({ kind: 'webhook', handler: 'stripeWebhook', eventType: 'x.y' });
    // The envelope header (built after beforeSend) carries no trace or user data either.
    const header = sent[0][0] as Record<string, unknown>;
    expect(Object.keys(header).every((k) => ['event_id', 'sent_at', 'sdk', 'dsn'].includes(k))).toBe(
      true,
    );
    expect(JSON.stringify(header)).not.toContain('jane@example.com');
    Sentry.setUser(null);
  });

  it('tags the deployed function name from the runtime', async () => {
    process.env.FUNCTION_TARGET = 'createPaymentIntent';
    try {
      await reportError(new Error('x'), { kind: 'callable' });
    } finally {
      delete process.env.FUNCTION_TARGET;
    }
    expect(sentEvents()[0].tags).toEqual({ kind: 'callable', function: 'createPaymentIntent' });
  });
});
