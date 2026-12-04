import { CONNECT_EVENTS, PLATFORM_EVENTS, assertWebhookUrls } from '../stripeWebhooks';
import {
  DRIFT_TARGETS,
  type DriftEndpoint,
  type DriftTarget,
  assertReadKey,
  checkTarget,
  endpointProblems,
  runDriftCheck,
} from '../webhookDrift';

const API = '2026-01-28.clover';
const PLATFORM_URL = 'https://us-central1-phoenix-cleanhouse.cloudfunctions.net/stripeEvents';
const CONNECT_URL =
  'https://us-central1-phoenix-cleanhouse.cloudfunctions.net/handleStripeConnectWebhook';

const platform = (over: Partial<DriftEndpoint> = {}): DriftEndpoint => ({
  id: 'we_platform',
  url: PLATFORM_URL,
  status: 'enabled',
  enabled_events: [...PLATFORM_EVENTS],
  api_version: API,
  application: null,
  ...over,
});

const connect = (over: Partial<DriftEndpoint> = {}): DriftEndpoint => ({
  id: 'we_connect',
  url: CONNECT_URL,
  status: 'enabled',
  enabled_events: [...CONNECT_EVENTS],
  api_version: API,
  application: 'ca_platform',
  ...over,
});

const platformSpec = { kind: 'platform' as const, url: PLATFORM_URL };
const connectSpec = { kind: 'connect' as const, url: CONNECT_URL };

describe('endpointProblems', () => {
  it('reports nothing when the endpoint matches the spec', () => {
    expect(endpointProblems([platform(), connect()], platformSpec, API)).toEqual([]);
    expect(endpointProblems([platform(), connect()], connectSpec, API)).toEqual([]);
  });

  it('ignores the order Stripe lists events in', () => {
    const reversed = platform({ enabled_events: [...PLATFORM_EVENTS].reverse() });
    expect(endpointProblems([reversed], platformSpec, API)).toEqual([]);
  });

  it('names events the endpoint is missing', () => {
    const events = PLATFORM_EVENTS.filter((e) => e !== 'refund.failed');
    const problems = endpointProblems([platform({ enabled_events: events })], platformSpec, API);
    expect(problems).toEqual([expect.stringContaining('missing: refund.failed')]);
  });

  it('names events the endpoint has beyond the spec', () => {
    const events = [...CONNECT_EVENTS, 'charge.refunded'];
    const problems = endpointProblems([connect({ enabled_events: events })], connectSpec, API);
    expect(problems).toEqual([expect.stringContaining('extra: charge.refunded')]);
  });

  it('treats a wildcard subscription as drift', () => {
    const problems = endpointProblems([platform({ enabled_events: ['*'] })], platformSpec, API);
    expect(problems).toEqual([expect.stringContaining('extra: *')]);
  });

  it('reports a URL with no enabled endpoint, ignoring disabled ones', () => {
    const problems = endpointProblems([platform({ status: 'disabled' })], platformSpec, API);
    expect(problems).toEqual([`platform: no enabled endpoint at ${PLATFORM_URL}`]);
  });

  it('reports two enabled endpoints on one URL, since each event would arrive twice', () => {
    const problems = endpointProblems([platform(), platform({ id: 'we_dup' })], platformSpec, API);
    expect(problems).toEqual([
      expect.stringContaining('2 enabled endpoints (we_platform, we_dup)'),
    ]);
  });

  it('reports an API version other than the pinned one, including the account default', () => {
    expect(endpointProblems([platform({ api_version: '2025-01-01' })], platformSpec, API)).toEqual([
      expect.stringContaining(`API version 2025-01-01, expected ${API}`),
    ]);
    expect(endpointProblems([platform({ api_version: null })], platformSpec, API)).toEqual([
      expect.stringContaining('account default'),
    ]);
  });

  it('reports a platform endpoint where a Connect one belongs, and the reverse', () => {
    expect(endpointProblems([connect({ application: null })], connectSpec, API)).toEqual([
      expect.stringContaining('is a platform endpoint; expected Connect'),
    ]);
    expect(endpointProblems([platform({ application: 'ca_platform' })], platformSpec, API)).toEqual(
      [expect.stringContaining('is a Connect endpoint; expected platform')],
    );
  });
});

describe('assertReadKey', () => {
  const production = DRIFT_TARGETS.find((t) => t.name === 'production')!;
  const staging = DRIFT_TARGETS.find((t) => t.name === 'staging')!;

  it('accepts only a restricted live key for production', () => {
    expect(() => assertReadKey(production, 'rk_live_abc')).not.toThrow();
    for (const key of ['sk_live_abc', 'rk_test_abc', 'sk_test_abc', 'pk_live_abc']) {
      expect(() => assertReadKey(production, key)).toThrow(production.keyEnv);
    }
  });

  it('accepts only test keys for staging', () => {
    expect(() => assertReadKey(staging, 'rk_test_abc')).not.toThrow();
    expect(() => assertReadKey(staging, 'sk_test_abc')).not.toThrow();
    for (const key of ['rk_live_abc', 'sk_live_abc']) {
      expect(() => assertReadKey(staging, key)).toThrow(staging.keyEnv);
    }
  });

  it('never repeats the key in its error', () => {
    const secret = 'sk_live_fake_MARKER';
    expect(() => assertReadKey(production, secret)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('MARKER') }),
    );
  });
});

describe('checkTarget', () => {
  const target: DriftTarget = {
    name: 'production',
    keyEnv: 'STRIPE_WEBHOOK_READ_KEY_PRODUCTION',
    keyPrefixes: ['rk_live_'],
    platformUrl: PLATFORM_URL,
    connectUrl: CONNECT_URL,
  };

  it('checks both endpoints and labels every problem with the target', async () => {
    const list = jest
      .fn()
      .mockResolvedValue([
        platform({ enabled_events: PLATFORM_EVENTS.filter((e) => e !== 'payout.failed') }),
      ]);
    const problems = await checkTarget(target, 'rk_live_abc', list, API);
    expect(list).toHaveBeenCalledWith('rk_live_abc');
    expect(problems).toEqual([
      expect.stringMatching(/^production: platform .*missing: payout\.failed/),
      `production: connect: no enabled endpoint at ${CONNECT_URL}`,
    ]);
  });

  it('refuses the wrong kind of key before calling Stripe', async () => {
    const list = jest.fn();
    await expect(checkTarget(target, 'sk_live_abc', list, API)).rejects.toThrow(target.keyEnv);
    expect(list).not.toHaveBeenCalled();
  });
});

describe('DRIFT_TARGETS', () => {
  it('points staging at the regroup-e2e functions the sandbox setup allows', () => {
    const staging = DRIFT_TARGETS.find((t) => t.name === 'staging')!;
    expect(() => assertWebhookUrls(staging.platformUrl, staging.connectUrl)).not.toThrow();
  });

  it('points production at the live functions', () => {
    const production = DRIFT_TARGETS.find((t) => t.name === 'production')!;
    expect([production.platformUrl, production.connectUrl]).toEqual([PLATFORM_URL, CONNECT_URL]);
  });

  it('reads each key from its own secret', () => {
    expect(DRIFT_TARGETS.map((t) => t.keyEnv)).toEqual([
      'STRIPE_WEBHOOK_READ_KEY_STAGING',
      'STRIPE_WEBHOOK_READ_KEY_PRODUCTION',
    ]);
  });
});

describe('runDriftCheck', () => {
  const lister = (endpoints: DriftEndpoint[]) => jest.fn().mockResolvedValue(endpoints);
  const stagingUrls = DRIFT_TARGETS.find((t) => t.name === 'staging')!;
  const stagingEndpoints = [
    platform({ url: stagingUrls.platformUrl }),
    connect({ url: stagingUrls.connectUrl }),
  ];
  const liveEndpoints = [platform(), connect()];

  it('passes when every target matches', async () => {
    const makeLister = jest.fn((target: DriftTarget) =>
      lister(target.name === 'staging' ? stagingEndpoints : liveEndpoints),
    );
    const result = await runDriftCheck(
      { STRIPE_WEBHOOK_READ_KEY_STAGING: 'rk_test_a', STRIPE_WEBHOOK_READ_KEY_PRODUCTION: 'rk_live_b' },
      makeLister,
      API,
    );
    expect(result).toEqual({ ok: ['staging', 'production'], problems: [] });
  });

  it('fails, rather than skipping, a target whose secret is unset', async () => {
    const makeLister = jest.fn(() => lister(stagingEndpoints));
    const result = await runDriftCheck({ STRIPE_WEBHOOK_READ_KEY_STAGING: 'rk_test_a' }, makeLister, API);
    expect(result.ok).toEqual(['staging']);
    expect(result.problems).toEqual([
      'production: STRIPE_WEBHOOK_READ_KEY_PRODUCTION is not set',
    ]);
  });

  it('reports a Stripe error by its type only, since messages can quote part of the key', async () => {
    const failing = jest.fn().mockRejectedValue(
      Object.assign(new Error('Invalid API Key provided: rk_live_****MARKER'), {
        type: 'StripeAuthenticationError',
      }),
    );
    const result = await runDriftCheck(
      { STRIPE_WEBHOOK_READ_KEY_STAGING: 'rk_test_a', STRIPE_WEBHOOK_READ_KEY_PRODUCTION: 'rk_live_b' },
      (target) => (target.name === 'production' ? failing : lister(stagingEndpoints)),
      API,
    );
    expect(result.problems).toEqual([
      "production: couldn't list webhook endpoints (StripeAuthenticationError)",
    ]);
    expect(result.problems.join('\n')).not.toContain('MARKER');
  });
});

describe('stray endpoints', () => {
  const target = DRIFT_TARGETS.find((t) => t.name === 'production')!;
  const stray = (url: string, status = 'enabled'): DriftEndpoint =>
    platform({ id: 'we_stray', url, status });

  it.each([
    'https://stripeevents-abc123-uc.a.run.app/',
    'https://europe-west1-phoenix-cleanhouse.cloudfunctions.net/stripeEvents',
  ])('reports another enabled endpoint aimed at Cloud Functions or Cloud Run: %s', async (url) => {
    const problems = await checkTarget(
      target,
      'rk_live_abc',
      jest.fn().mockResolvedValue([platform(), connect(), stray(url)]),
      API,
    );
    expect(problems).toEqual([`production: we_stray: another enabled endpoint on our functions, at ${url}`]);
  });

  it('ignores third-party endpoints and disabled strays', async () => {
    const problems = await checkTarget(
      target,
      'rk_live_abc',
      jest
        .fn()
        .mockResolvedValue([
          platform(),
          connect(),
          stray('https://hooks.example.com/stripe'),
          stray('https://stripeevents-abc123-uc.a.run.app/', 'disabled'),
        ]),
      API,
    );
    expect(problems).toEqual([]);
  });
});

describe('runDriftCheck error output', () => {
  it('prints only the name of an unexpected error, never its message', async () => {
    const result = await runDriftCheck(
      { STRIPE_WEBHOOK_READ_KEY_STAGING: 'rk_test_a', STRIPE_WEBHOOK_READ_KEY_PRODUCTION: 'rk_live_b' },
      () => jest.fn().mockRejectedValue(new TypeError('fetch failed for rk_live_MARKER')),
      API,
    );
    expect(result.problems).toEqual([
      "staging: couldn't list webhook endpoints (TypeError)",
      "production: couldn't list webhook endpoints (TypeError)",
    ]);
  });

  it('still prints its own key-kind refusal', async () => {
    const result = await runDriftCheck(
      { STRIPE_WEBHOOK_READ_KEY_STAGING: 'rk_test_a', STRIPE_WEBHOOK_READ_KEY_PRODUCTION: 'sk_live_b' },
      () => jest.fn().mockResolvedValue([]),
      API,
    );
    expect(result.problems).toContainEqual(
      expect.stringMatching(/^production: STRIPE_WEBHOOK_READ_KEY_PRODUCTION must be a rk_live_ key/),
    );
  });
});
