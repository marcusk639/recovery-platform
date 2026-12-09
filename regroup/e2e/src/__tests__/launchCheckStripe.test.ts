import { LEGACY_PRICE_IDS } from '../launchcheck/projects';
import {
  keyProblem,
  legacySubscriptionsCheck,
  portalCheck,
  priceProblems,
  tierPricesCheck,
} from '../launchcheck/stripe';
import { priceSource } from '../launchcheck/stripeGroup';
import { TIER_PRICES } from '../launchcheck/tiers';
import { fakeStripe, portal, PRICE_ENV, priceFor } from './helpers/stripeLaunchFixtures';

describe('key handling', () => {
  it('accepts only a restricted live key and refuses sk_ keys without repeating them', () => {
    expect(keyProblem('rk_live_abc')).toBeUndefined();
    expect(keyProblem('sk_live_abc123')).toMatch(/secret \(sk_\) key; refusing/);
    expect(keyProblem('sk_live_abc123')).not.toMatch(/abc123/);
    expect(keyProblem('rk_test_abc')).toMatch(/must be a restricted live key/);
  });
});

describe('M2b portal', () => {
  it('passes with Switch plans off and the other three on', async () => {
    expect((await portalCheck(fakeStripe()).run()).ok).toBe(true);
  });

  it('fails with Switch plans on, a feature off, or not exactly one default', async () => {
    const on = await portalCheck(
      fakeStripe({
        portals: [
          portal({
            subscription_update: true,
            payment_method_update: true,
            invoice_history: false,
            subscription_cancel: true,
          }),
        ],
      }),
    ).run();
    expect(on).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/Switch plans is on, invoice history is off/),
    });
    const none = await portalCheck(fakeStripe({ portals: [] })).run();
    expect(none).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/0 active default portal configurations/),
    });
  });
});

describe('C7b legacy subscriptions', () => {
  it('passes when only canceled subscriptions remain on the legacy prices', async () => {
    const stripe = fakeStripe({
      subs: { [LEGACY_PRICE_IDS[0]]: [{ id: 'sub_old', status: 'canceled' }] },
    });
    expect((await legacySubscriptionsCheck(stripe, LEGACY_PRICE_IDS).run()).ok).toBe(true);
  });

  it('fails listing active, trialing and past_due ones', async () => {
    const stripe = fakeStripe({
      subs: {
        [LEGACY_PRICE_IDS[0]]: [
          { id: 'sub_a', status: 'active' },
          { id: 'sub_b', status: 'past_due' },
        ],
        [LEGACY_PRICE_IDS[1]]: [{ id: 'sub_c', status: 'trialing' }],
      },
    });
    const r = await legacySubscriptionsCheck(stripe, LEGACY_PRICE_IDS).run();
    expect(r).toMatchObject({
      ok: false,
      detail: expect.stringMatching(
        /^3 legacy subscription\(s\) still live: sub_a \(active\), sub_b \(past_due\), sub_c \(trialing\)/,
      ),
    });
  });

  // A legacy subscription has two items, the house price and the guest price, so
  // listing by each price returns it twice (production reported 14 for 7).
  it('counts a subscription on two legacy prices once', async () => {
    const stripe = fakeStripe({
      subs: {
        [LEGACY_PRICE_IDS[0]]: [
          { id: 'sub_two_items', status: 'active' },
          { id: 'sub_house_only', status: 'active' },
        ],
        [LEGACY_PRICE_IDS[1]]: [{ id: 'sub_two_items', status: 'active' }],
      },
    });
    const r = await legacySubscriptionsCheck(stripe, LEGACY_PRICE_IDS).run();
    expect(r).toMatchObject({
      ok: false,
      detail: expect.stringMatching(
        /^2 legacy subscription\(s\) still live: sub_two_items \(active\), sub_house_only \(active\)\. /,
      ),
    });
  });
});

describe('C2 tier prices', () => {
  const src = () => ({ env: PRICE_ENV, source: 'the deployed runtime env' });

  it('passes when the account is Regroup and all 12 prices are as sold', async () => {
    expect(await tierPricesCheck(fakeStripe(), src).run()).toMatchObject({
      ok: true,
      detail: expect.stringMatching(/all 12 prices OK \(from the deployed runtime env\)/),
    });
  });

  it("fails on another account's key", async () => {
    expect(await tierPricesCheck(fakeStripe({ account: 'acct_other' }), src).run()).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/belongs to acct_other/),
    });
  });

  it('fails on a test-mode, archived or mispriced price', async () => {
    const stripe = fakeStripe({
      price: (id) => {
        const name = id.replace(/^price_/, '');
        return name === 'STRIPE_PRICE_TRAD_STARTER'
          ? priceFor(name, { livemode: false, active: false, unit_amount: 100 })
          : priceFor(name);
      },
    });
    const r = await tierPricesCheck(stripe, src).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(
      /STRIPE_PRICE_TRAD_STARTER: not live, archived, amount 100, expected 6900/,
    );
  });

  it('port of verifyLive: interval, currency and interval count', () => {
    const want = TIER_PRICES.STRIPE_PRICE_OXFORD_PLUS_ANNUAL;
    expect(
      priceProblems(
        priceFor('STRIPE_PRICE_OXFORD_PLUS_ANNUAL', {
          currency: 'eur',
          recurring: { interval: 'month', interval_count: 2 },
        }),
        want,
      ),
    ).toEqual([
      'interval month, expected year',
      'currency eur, expected usd',
      'every 2 months, expected every 1',
    ]);
  });

  it('reads prices from the deployed env when gcp found all 12, else from stripe-prices.env', () => {
    expect(priceSource({ deployedPrices: PRICE_ENV }, () => '').source).toBe(
      'the deployed runtime env',
    );
    const fallback = priceSource(
      { deployedPrices: { STRIPE_PRICE_TRAD_STARTER: 'price_x' } },
      () => 'STRIPE_PRICE_TRAD_STARTER=price_file',
    );
    expect(fallback).toEqual({
      env: { STRIPE_PRICE_TRAD_STARTER: 'price_file' },
      source: 'scripts/stripe-prices.env',
    });
  });
});
