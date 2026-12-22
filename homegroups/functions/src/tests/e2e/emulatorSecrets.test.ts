/**
 * scripts/e2e/secrets.js: the pure half of write-emulator-secrets.js. It must
 * never let a live Stripe value into the emulator's .secret.local.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const secrets = require('../../../scripts/e2e/secrets');

const {
  pickStripeKey,
  productIdsFromPrices,
  assertWebhookSecret,
  mergeSecretFile,
  parseSecretFile,
} = secrets;

// Built at runtime so no literal key-shaped string sits in the source.
const key = (prefix: string) => `${prefix}_${'x'.repeat(24)}`;

describe('pickStripeKey', () => {
  it('prefers a test key from the environment', () => {
    expect(
      pickStripeKey({ kind: 'secret', envValue: key('sk_test'), existingValue: key('rk_test') }),
    ).toEqual({ value: key('sk_test'), source: 'env' });
  });

  it('keeps a test key already in .secret.local when the env has none', () => {
    expect(pickStripeKey({ kind: 'secret', existingValue: key('rk_test') })).toEqual({
      value: key('rk_test'),
      source: 'existing',
    });
  });

  describe('staging (homegroups-e2e Secret Manager) as the third source', () => {
    it('is asked only when neither the env nor .secret.local has a key', () => {
      const fetchStaging = jest.fn(() => key('sk_test'));
      expect(pickStripeKey({ kind: 'secret', envValue: key('sk_test'), fetchStaging }).source).toBe(
        'env',
      );
      expect(
        pickStripeKey({ kind: 'secret', existingValue: key('rk_test'), fetchStaging }).source,
      ).toBe('existing');
      expect(fetchStaging).not.toHaveBeenCalled();
    });

    it('uses a test key from staging', () => {
      expect(pickStripeKey({ kind: 'publishable', fetchStaging: () => key('pk_test') })).toEqual({
        value: key('pk_test'),
        source: 'staging',
      });
    });

    it.each([
      ['a placeholder value', 'e2e-placeholder'],
      ['a missing secret', undefined],
      ['a key of the wrong kind', `pk_test_${'x'.repeat(24)}`],
    ])('falls back to the placeholder on %s', (_label, value) => {
      const picked = pickStripeKey({ kind: 'secret', fetchStaging: () => value });
      expect(picked.source).toBe('placeholder');
      expect(picked.value).toMatch(/^sk_test_placeholder/);
    });

    it('never takes a live key from staging, and says so without the value', () => {
      const value = key('sk_live');
      const picked = pickStripeKey({ kind: 'secret', fetchStaging: () => value });
      expect(picked.source).toBe('placeholder');
      expect(picked.note).toMatch(/live/);
      expect(picked.note).not.toContain(value);
    });
  });

  it('falls back to a placeholder when neither has one', () => {
    const picked = pickStripeKey({ kind: 'publishable' });
    expect(picked.source).toBe('placeholder');
    expect(picked.value).toMatch(/^pk_test_/);
  });

  it.each([
    ['secret', 'sk_live'],
    ['secret', 'rk_live'],
    ['publishable', 'pk_live'],
  ])('refuses a live %s key from the environment (%s)', (kind, prefix) => {
    expect(() => pickStripeKey({ kind, envValue: key(prefix) })).toThrow(/live/);
  });

  it('refuses a live key already in .secret.local instead of keeping it', () => {
    expect(() => pickStripeKey({ kind: 'secret', existingValue: key('sk_live') })).toThrow(/live/);
  });

  it('refuses a value of the wrong kind', () => {
    expect(() => pickStripeKey({ kind: 'secret', envValue: key('pk_test') })).toThrow(
      /not a test-mode secret key/,
    );
    expect(() => pickStripeKey({ kind: 'publishable', envValue: key('sk_test') })).toThrow(
      /not a test-mode publishable key/,
    );
  });

  it('never puts the key itself in an error message', () => {
    const value = key('sk_live');
    try {
      pickStripeKey({ kind: 'secret', envValue: value });
      throw new Error('expected a throw');
    } catch (error) {
      expect((error as Error).message).not.toContain(value);
    }
  });
});

describe('productIdsFromPrices', () => {
  const price = (lookup_key: string, product: string, livemode = false) => ({
    lookup_key,
    product,
    livemode,
  });
  const prices = [
    price('homegroups_group_yearly', 'prod_G'),
    price('homegroups_intergroup_a_yearly', 'prod_A'),
    price('homegroups_intergroup_b_yearly', 'prod_B'),
  ];

  it("maps each lookup key's product to its env name", () => {
    expect(productIdsFromPrices(prices)).toEqual({
      STRIPE_PRODUCT_ID_GROUP: 'prod_G',
      STRIPE_PRODUCT_ID_INTERGROUP_A: 'prod_A',
      STRIPE_PRODUCT_ID_INTERGROUP_B: 'prod_B',
    });
  });

  it('accepts an expanded product object', () => {
    const expanded = prices.map((p) => ({ ...p, product: { id: p.product } }));
    expect(productIdsFromPrices(expanded).STRIPE_PRODUCT_ID_GROUP).toBe('prod_G');
  });

  it('refuses live-mode prices', () => {
    expect(() =>
      productIdsFromPrices([...prices.slice(1), price('homegroups_group_yearly', 'prod_G', true)]),
    ).toThrow(/live mode/);
  });

  it('names a missing lookup key', () => {
    expect(() => productIdsFromPrices(prices.slice(1))).toThrow(/homegroups_group_yearly/);
  });
});

describe('assertWebhookSecret', () => {
  it('accepts a whsec_ secret', () => {
    expect(() => assertWebhookSecret(key('whsec'))).not.toThrow();
  });

  it.each(['', 'sk_test_abc', undefined])('refuses %p', (value) => {
    expect(() => assertWebhookSecret(value)).toThrow(/whsec_/);
  });
});

describe('mergeSecretFile / parseSecretFile', () => {
  it('replaces known keys, keeps other lines and adds new keys', () => {
    const existing = '# note\nSTRIPE_SECRET_KEY=old\nOTHER=keep\n';
    const merged = mergeSecretFile(existing, { STRIPE_SECRET_KEY: 'new', ADDED: '1' });
    expect(merged).toBe('# note\nSTRIPE_SECRET_KEY=new\nOTHER=keep\nADDED=1\n');
  });

  it('parses KEY=VALUE lines, stripping quotes and skipping comments', () => {
    expect(parseSecretFile('# c\nA="1"\nB=2\n\nbad line\n')).toEqual({ A: '1', B: '2' });
  });

  it('starts an empty file cleanly', () => {
    expect(mergeSecretFile('', { A: '1' })).toBe('A=1\n');
  });
});

describe('no line injection into .secret.local', () => {
  it('trims surrounding whitespace from a key', () => {
    expect(pickStripeKey({ kind: 'secret', envValue: ` ${key('sk_test')}\n` }).value).toBe(key('sk_test'));
  });

  it.each([
    `${key('sk_test')}\nNODE_OPTIONS=--require=/tmp/x.js`,
    `${key('sk_test')} extra`,
    `${key('sk_test')}=`,
  ])('refuses a key with anything after it: %p', (value) => {
    expect(() => pickStripeKey({ kind: 'secret', envValue: value })).toThrow(/not a test-mode secret key/);
  });

  it('falls back to the placeholder for a staging value with an embedded line', () => {
    const picked = pickStripeKey({
      kind: 'publishable',
      fetchStaging: () => `${key('pk_test')}\nEVIL=1`,
    });
    expect(picked.source).toBe('placeholder');
  });

  it('refuses a webhook secret or product id with an embedded line', () => {
    expect(() => assertWebhookSecret(`${key('whsec')}\nEVIL=1`)).toThrow(/whsec_/);
    expect(() =>
      productIdsFromPrices([
        { lookup_key: 'homegroups_group_yearly', product: 'prod_G\nEVIL=1', livemode: false },
        { lookup_key: 'homegroups_intergroup_a_yearly', product: 'prod_A', livemode: false },
        { lookup_key: 'homegroups_intergroup_b_yearly', product: 'prod_B', livemode: false },
      ]),
    ).toThrow(/product id/);
  });

  it('mergeSecretFile refuses any value with a line break', () => {
    expect(() => mergeSecretFile('', { A: 'ok\nB=evil' })).toThrow(/line break/);
    expect(() => mergeSecretFile('', { A: 'ok\rB=evil' })).toThrow(/line break/);
  });
});
