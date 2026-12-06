import {
  alertPoliciesCheck,
  phoneSignInCheck,
  STORAGE_RULES_ROLE,
  storageAgentIamCheck,
} from '../launchcheck/gcp/access';
import { ApiError } from '../launchcheck/gcp/api';
import { autoPayFlagsCheck, salesSwitchCheck, weeklyTransfersCheck } from '../launchcheck/gcp/data';
import type { DeployedFunction } from '../launchcheck/gcp/functions';
import { expectedRuntimeEnv } from '../launchcheck/gcp/index';
import {
  envProblems,
  runtimeEnvCheck,
  secretVersionsCheck,
  type LaunchState,
} from '../launchcheck/gcp/runtime';
import { ALERT_POLICIES } from '../launchcheck/projects';
import { TIER_PRICE_VARS } from '../launchcheck/tiers';
import { fakeGcp, PROD, STAGING } from './helpers/launchCheckFixtures';

const fn = (
  name: string,
  env: Record<string, string> = {},
  secrets: object[] = [],
): DeployedFunction => ({
  name: `projects/p/locations/us-central1/functions/${name}`,
  state: 'ACTIVE',
  serviceConfig: { environmentVariables: env, secretEnvironmentVariables: secrets as never },
});

describe('runtime env', () => {
  const prices = Object.fromEntries(TIER_PRICE_VARS.map((k, i) => [k, `price_${i}`]));
  const expected = {
    required: { ...prices, CONNECT_BASE_URL: 'https://regroup-app.com/connect' },
    optional: { WEB_BASE_URL: 'https://regroup-app.com' },
  };
  const env = {
    ...prices,
    CONNECT_BASE_URL: 'https://regroup-app.com/connect',
    TIER_BILLING_ENABLED: 'true',
  };
  const sample = (e: Record<string, string>) => async () =>
    ['createOperatorSubscription', 'stripeEvents', 'connectStripeAccount'].map((n) => fn(n, e));

  it('passes, notes code-defaulted keys, and hands the deployed prices to later groups', async () => {
    const state: LaunchState = {};
    const r = await runtimeEnvCheck(sample(env), () => expected, state).run();
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/code default applies: WEB_BASE_URL/);
    expect(state.deployedPrices).toEqual(prices);
  });

  it('fails on a missing flag, a wrong value and a differing price, without printing prices', async () => {
    const bad = {
      ...env,
      TIER_BILLING_ENABLED: 'false',
      CONNECT_BASE_URL: 'https://x',
      WEB_BASE_URL: 'https://y',
      STRIPE_PRICE_TRAD_STARTER: 'price_other',
    };
    const r = await runtimeEnvCheck(sample(bad), () => expected, {}).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/TIER_BILLING_ENABLED=false \(expected true\)/);
    expect(r.detail).toMatch(/CONNECT_BASE_URL=https:\/\/x/);
    expect(r.detail).toMatch(/WEB_BASE_URL=https:\/\/y/);
    expect(r.detail).toMatch(/STRIPE_PRICE_TRAD_STARTER differs/);
    expect(r.detail).not.toMatch(/price_other/);
  });

  it('a required key with no known value must still be a price id', () => {
    expect(
      envProblems(
        { required: { STRIPE_PRICE_X: undefined }, optional: {} },
        { STRIPE_PRICE_X: 'oops' },
      ),
    ).toEqual(['STRIPE_PRICE_X is not a price id']);
    expect(envProblems({ required: { STRIPE_PRICE_X: undefined }, optional: {} }, {})).toEqual([
      'STRIPE_PRICE_X unset',
    ]);
  });

  it('production requires what stripe-prices.env ships; launch-config keys it lacks are optional', () => {
    const repo = {
      read: () =>
        'CONNECT_BASE_URL=https://regroup-app.com/connect\nTIER_BILLING_ENABLED=true\nSTRIPE_PRICE_TRAD_STARTER=price_a',
      list: () => [],
    };
    const e = expectedRuntimeEnv(PROD, repo);
    expect(e.required).toMatchObject({
      CONNECT_BASE_URL: 'https://regroup-app.com/connect',
      TIER_BILLING_ENABLED: 'true',
      STRIPE_PRICE_TRAD_STARTER: 'price_a',
    });
    expect(e.required.STRIPE_PRICE_OXFORD_PLUS).toBeUndefined();
    expect(e.optional).toMatchObject({ WEB_BASE_URL: 'https://regroup-app.com' });
    expect(expectedRuntimeEnv(STAGING, repo).optional.WEB_BASE_URL).toBe(
      'https://regroup-e2e.web.app',
    );
  });
});

describe('secret versions', () => {
  const versions = (...v: [number, string][]) => ({
    versions: v.map(([n, state]) => ({ name: `projects/1/secrets/S/versions/${n}`, state })),
  });

  it('passes for latest or the newest enabled version', async () => {
    const gcp = fakeGcp({
      'secrets/STRIPE_SECRET_KEY/versions': versions([7, 'ENABLED'], [6, 'ENABLED']),
    });
    const load = async () => [
      fn('a', {}, [
        { key: 'K', secret: 'STRIPE_SECRET_KEY', version: '7' },
        { key: 'L', secret: 'OTHER', version: 'latest' },
      ]),
    ];
    expect(await secretVersionsCheck(gcp, load).run()).toMatchObject({
      ok: true,
      detail: '2 secret bindings, all latest or the newest enabled version',
    });
  });

  it('fails grouping functions bound to an older version', async () => {
    const gcp = fakeGcp({
      'secrets/STRIPE_SECRET_KEY/versions': versions([8, 'ENABLED'], [7, 'ENABLED']),
    });
    const load = async () =>
      ['a', 'b'].map((n) => fn(n, {}, [{ key: 'K', secret: 'STRIPE_SECRET_KEY', version: '7' }]));
    const r = await secretVersionsCheck(gcp, load).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/STRIPE_SECRET_KEY \(newest enabled 8\): a@7, b@7/);
    expect(gcp.calls.filter((c) => c.includes('versions'))).toHaveLength(1);
  });
});

describe('IAM, alerts and phone sign-in', () => {
  const agent = 'serviceAccount:service-155@gcp-sa-firebasestorage.iam.gserviceaccount.com';
  const iam = (members: string[]) => ({
    'projects/phoenix-cleanhouse:getIamPolicy': {
      bindings: [{ role: STORAGE_RULES_ROLE, members }],
    },
    'v1/projects/phoenix-cleanhouse': { projectNumber: '155' },
  });

  it('the Storage agent check passes with the grant and fails without it', async () => {
    expect((await storageAgentIamCheck(fakeGcp(iam([agent]))).run()).ok).toBe(true);
    const r = await storageAgentIamCheck(fakeGcp(iam(['user:someone@example.com']))).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /service-155@gcp-sa-firebasestorage.*lacks roles\/firebaserules.firestoreServiceAgent/,
    );
  });

  const policies = (overrides: Record<string, unknown> = {}) =>
    Object.fromEntries(
      ALERT_POLICIES.map((p) => [
        `alertPolicies/${p.id}`,
        overrides[p.id] ?? {
          enabled: true,
          notificationChannels: ['projects/p/notificationChannels/1'],
        },
      ]),
    );

  it('alerts pass when every policy is enabled on an enabled channel', async () => {
    const gcp = fakeGcp({ ...policies(), 'notificationChannels/1': { enabled: true } });
    expect((await alertPoliciesCheck(gcp).run()).ok).toBe(true);
  });

  it('alerts fail on a missing, disabled or channel-less policy', async () => {
    const [a, b, c] = ALERT_POLICIES.map((p) => p.id);
    const gcp = fakeGcp({
      ...policies({
        [a]: new ApiError(404, 'gone'),
        [b]: { enabled: false, notificationChannels: ['projects/p/notificationChannels/1'] },
        [c]: { enabled: true, notificationChannels: ['projects/p/notificationChannels/2'] },
      }),
      'notificationChannels/1': { enabled: true },
      'notificationChannels/2': { enabled: false },
    });
    const r = await alertPoliciesCheck(gcp).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(new RegExp(`\\(${a}\\) not found`));
    expect(r.detail).toMatch(new RegExp(`\\(${b}\\) disabled`));
    expect(r.detail).toMatch(new RegExp(`\\(${c}\\) notifies no enabled channel`));
  });

  it('phone sign-in passes when disabled and fails when enabled (go-live A5)', async () => {
    expect(
      (
        await phoneSignInCheck(
          fakeGcp({ '/config': { signIn: { phoneNumber: { enabled: false } } } }),
        ).run()
      ).ok,
    ).toBe(true);
    const r = await phoneSignInCheck(
      fakeGcp({ '/config': { signIn: { phoneNumber: { enabled: true } } } }),
    ).run();
    expect(r).toMatchObject({ ok: false, detail: expect.stringMatching(/A5/) });
  });
});

describe('Firestore and log reads', () => {
  const count = (n: string) => ({
    ':runAggregationQuery': () => [{ result: { aggregateFields: { n: { integerValue: n } } } }],
  });

  it('auto-pay passes at 0 and fails above it, using a count query on guests.autoPayEnabled', async () => {
    let body: unknown;
    const gcp = fakeGcp({
      ':runAggregationQuery': (b: unknown) => (
        (body = b),
        [{ result: { aggregateFields: { n: { integerValue: '0' } } } }]
      ),
    });
    expect((await autoPayFlagsCheck(gcp).run()).ok).toBe(true);
    expect(JSON.stringify(body)).toMatch(
      /"collectionId":"guests".*"fieldPath":"autoPayEnabled".*"booleanValue":true/,
    );
    expect(await autoPayFlagsCheck(fakeGcp(count('2'))).run()).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/^2 guests/),
    });
  });

  it('the sales switch is INFO whatever its value', async () => {
    const open = await salesSwitchCheck(
      fakeGcp({ 'documents/config/sales': { fields: { open: { booleanValue: true } } } }),
    ).run();
    expect(open).toMatchObject({ ok: true, info: true, detail: expect.stringMatching(/OPEN/) });
    const missing = await salesSwitchCheck(fakeGcp({})).run();
    expect(missing).toMatchObject({
      ok: true,
      info: true,
      detail: expect.stringMatching(/does not exist: sales are CLOSED/),
    });
  });

  const logs = (entries: object[]) => ({ 'entries:list': () => ({ entries }) });
  const now = () => new Date('2026-12-07T00:00:00Z');

  it('weeklyTransfers passes when the last run had 0 failures', async () => {
    const r = await weeklyTransfersCheck(
      fakeGcp(
        logs([
          {
            timestamp: 't1',
            jsonPayload: { message: 'weekly_summaries.done', failed: 0, written: 4 },
          },
        ]),
      ),
      now,
    ).run();
    expect(r).toMatchObject({ ok: true, detail: 'run at t1: 0 failed, 4 written' });
  });

  it('weeklyTransfers fails on failed > 0 or any resident_failed, and is INFO before the first run', async () => {
    const failed = await weeklyTransfersCheck(
      fakeGcp(
        logs([{ timestamp: 't1', jsonPayload: { message: 'weekly_summaries.done', failed: 2 } }]),
      ),
      now,
    ).run();
    expect(failed).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/2 failed residents/),
    });
    const resident = await weeklyTransfersCheck(
      fakeGcp(logs([{ jsonPayload: { message: 'weekly_summaries.resident_failed' } }])),
      now,
    ).run();
    expect(resident.ok).toBe(false);
    const none = await weeklyTransfersCheck(fakeGcp(logs([])), now).run();
    expect(none).toMatchObject({
      ok: true,
      info: true,
      detail: expect.stringMatching(/since 2026-11-29T00:00:00.000Z: no run yet/),
    });
  });
});
