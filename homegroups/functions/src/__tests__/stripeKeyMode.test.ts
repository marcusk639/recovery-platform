import {
  assertNotLiveInEmulator,
  matchingPublishableKey,
  stripeKeyMode,
} from '../utils/stripeKeyMode';

describe('stripeKeyMode', () => {
  it.each([
    ['sk_live_abc', 'live'],
    ['rk_live_abc', 'live'],
    ['pk_live_abc', 'live'],
    ['sk_test_abc', 'test'],
    ['rk_test_abc', 'test'],
    ['pk_test_abc', 'test'],
  ])('reads %s as %s', (key, mode) => {
    expect(stripeKeyMode(key)).toBe(mode);
  });

  it.each([[undefined], [''], ['whsec_abc'], ['live_sk_abc']])('has no mode for %p', (key) => {
    expect(stripeKeyMode(key)).toBeUndefined();
  });
});

describe('assertNotLiveInEmulator', () => {
  it('refuses a live key in the functions emulator', () => {
    expect(() => assertNotLiveInEmulator('sk_live_abc', { FUNCTIONS_EMULATOR: 'true' })).toThrow(
      /live Stripe key/,
    );
  });

  it('allows a test key in the emulator and a live key outside it', () => {
    expect(() =>
      assertNotLiveInEmulator('sk_test_abc', { FUNCTIONS_EMULATOR: 'true' }),
    ).not.toThrow();
    expect(() => assertNotLiveInEmulator('sk_live_abc', {})).not.toThrow();
  });
});

describe('matchingPublishableKey', () => {
  it('returns the publishable key when its mode matches the secret key', () => {
    expect(matchingPublishableKey('sk_live_s', 'pk_live_p')).toBe('pk_live_p');
    expect(matchingPublishableKey('rk_test_s', 'pk_test_p')).toBe('pk_test_p');
  });

  it('refuses a test publishable key with a live secret key, and the reverse', () => {
    expect(() => matchingPublishableKey('sk_live_s', 'pk_test_p')).toThrow(/test mode.*live mode/);
    expect(() => matchingPublishableKey('sk_test_s', 'pk_live_p')).toThrow(/live mode.*test mode/);
  });

  it('refuses a missing or non-publishable key', () => {
    expect(() => matchingPublishableKey('sk_live_s', undefined)).toThrow(/not configured/);
    expect(() => matchingPublishableKey('sk_live_s', 'sk_live_x')).toThrow(/not configured/);
    expect(() => matchingPublishableKey(undefined, 'pk_live_p')).toThrow(/not configured/);
  });
});
