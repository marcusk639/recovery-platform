import { runGroups } from '../launchcheck/groups';
import { LEGACY_PRICE_IDS } from '../launchcheck/projects';
import { stripeGroup, webhookDriftCheck, type StripeDeps } from '../launchcheck/stripeGroup';
import { CONNECT_EVENTS, PLATFORM_EVENTS } from '../stripeWebhooks';
import { DRIFT_TARGETS } from '../webhookDrift';
import { PROD, STAGING } from './helpers/launchCheckFixtures';
import { fakeStripe } from './helpers/stripeLaunchFixtures';

describe('stripe group', () => {
  const deps = (env: Record<string, string>, over: Partial<StripeDeps> = {}): StripeDeps => ({
    env,
    spec: PROD,
    state: {},
    createStripe: () => fakeStripe(),
    listEndpoints: async () => [],
    apiVersion: () => '2026-01-28.clover',
    readPricesEnv: () => '',
    legacyPrices: LEGACY_PRICE_IDS,
    ...over,
  });

  it('skips when no key is set, and on staging', async () => {
    expect(await stripeGroup(deps({})).prepare()).toEqual({
      skip: expect.stringMatching(/STRIPE_LAUNCHCHECK_KEY .* is not set/),
    });
    expect(
      await stripeGroup(deps({ STRIPE_LAUNCHCHECK_KEY: 'rk_live_x' }, { spec: STAGING })).prepare(),
    ).toEqual({ skip: expect.stringMatching(/production only/) });
  });

  it('refuses an sk_ key: its three checks fail, and the key never reaches a Stripe client', async () => {
    const createStripe = jest.fn(() => fakeStripe());
    const report = await runGroups([
      stripeGroup(deps({ STRIPE_LAUNCHCHECK_KEY: 'sk_live_secret999' }, { createStripe })),
    ]);
    expect(createStripe).not.toHaveBeenCalled();
    const failed = report.results.filter((r) => !r.ok);
    expect(failed).toHaveLength(3);
    expect(failed[0].detail).toMatch(/refusing/);
    expect(JSON.stringify(report)).not.toMatch(/secret999/);
    expect(report.results.find((r) => r.name.includes('M2a'))).toMatchObject({ skipped: true });
  });

  it('names a Stripe error by type and code, never by its message', async () => {
    const err = Object.assign(new Error('Invalid API Key provided: rk_live_****wxyz'), {
      type: 'StripeAuthenticationError',
      statusCode: 401,
    });
    const stripe = {
      ...fakeStripe(),
      billingPortal: { configurations: { list: async () => Promise.reject(err) } },
    };
    const report = await runGroups([
      stripeGroup(deps({ STRIPE_LAUNCHCHECK_KEY: 'rk_live_k' }, { createStripe: () => stripe })),
    ]);
    const portalResult = report.results.find((r) => r.name.includes('M2b'))!;
    expect(portalResult).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/StripeAuthenticationError 401/),
    });
    expect(portalResult.detail).not.toMatch(/wxyz/);
  });

  it('runs the live webhook drift check alone when only its key is set', async () => {
    const target = DRIFT_TARGETS.find((t) => t.name === 'production')!;
    const endpoints = [
      {
        id: 'we_p',
        url: target.platformUrl,
        status: 'enabled',
        enabled_events: [...PLATFORM_EVENTS],
        api_version: '2026-01-28.clover',
        application: null,
      },
      {
        id: 'we_c',
        url: target.connectUrl,
        status: 'enabled',
        enabled_events: [...CONNECT_EVENTS],
        api_version: '2026-01-28.clover',
        application: 'ca_1',
      },
    ] as never[];
    const report = await runGroups([
      stripeGroup(
        deps(
          { STRIPE_WEBHOOK_READ_KEY_PRODUCTION: 'rk_live_w' },
          { listEndpoints: async () => endpoints },
        ),
      ),
    ]);
    expect(report.results.find((r) => r.name.includes('M2a'))).toMatchObject({ ok: true });
    expect(report.results.filter((r) => r.skipped)).toHaveLength(3);
  });

  it('the drift check fails on a missing event and refuses a test key', async () => {
    const target = DRIFT_TARGETS.find((t) => t.name === 'production')!;
    const one = [
      {
        id: 'we_p',
        url: target.platformUrl,
        status: 'enabled',
        enabled_events: ['invoice.paid'],
        api_version: '2026-01-28.clover',
        application: null,
      },
    ] as never[];
    const drift = await webhookDriftCheck('rk_live_w', async () => one, '2026-01-28.clover').run();
    expect(drift).toMatchObject({
      ok: false,
      detail: expect.stringMatching(
        /production: platform we_p: missing: .*connect: no enabled endpoint/,
      ),
    });
    const test = await webhookDriftCheck('rk_test_w', async () => one, '2026-01-28.clover').run();
    expect(test).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/must be a rk_live_ key/),
    });
  });
});
