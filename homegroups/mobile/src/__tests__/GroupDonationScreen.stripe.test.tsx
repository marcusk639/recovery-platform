import {
  act,
  advance,
  byTestID,
  completeDonation,
  emitUrl,
  has,
  mockCallable,
  mockDispatch,
  mockGoBack,
  mockHttpsCallable,
  mockInitPaymentSheet,
  mockPresentPaymentSheet,
  mockState,
  pressable,
  press,
  render,
  setUp,
  tap,
  texts,
  typeInto,
  withGroup,
} from './groupDonationHarness';

// Characterization tests: the Stripe Connect card donation.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const INPUT = 'donation-amount-input';
const PAY = 'stripe-payment-button';
// Stripe's return URL names the payment; the harness's intent has client
// secret 'pi_secret'. A link that names no payment is ignored.
const REDIRECT =
  'homegroups-app://stripe-redirect?payment_intent_client_secret=pi_secret&redirect_status=';
const payDisabled = (root: Root) => pressable(root, PAY).props.disabled;

async function openCard(amount?: string) {
  withGroup({venmo: 'alice'}, 'acct_1');
  const root = await render();
  await press(root, 'stripe-option-button');
  if (amount !== undefined) {
    await typeInto(root, INPUT, amount);
  }
  return root;
}

const pay = async (root: Root) => press(root, PAY);

describe('GroupDonationScreen — card form', () => {
  it('opens from the card option with $10 filled in', async () => {
    const root = await openCard();
    expect(has(root, 'stripe-option-button')).toBe(false);
    expect(has(root, 'venmo-button')).toBe(false);
    const input = byTestID(root, INPUT)[0];
    expect(input.props).toMatchObject({
      value: '10',
      placeholder: '10',
      keyboardType: 'numeric',
    });
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Back to options',
        'Pay with Card',
        'Donate to Test Group',
        'Donation Amount ($)',
        'USD',
        'Pay $10',
        'Secure payment processing powered by Stripe.',
      ]),
    );
    expect(payDisabled(root)).toBe(false);
  });

  it('goes back to the options and keeps the typed amount', async () => {
    const root = await openCard('30');
    await press(root, 'Back to options');
    expect(has(root, INPUT)).toBe(false);
    expect(has(root, 'venmo-button')).toBe(true);
    await press(root, 'stripe-option-button');
    expect(byTestID(root, INPUT)[0].props.value).toBe('30');
  });

  it.each([
    ['25', '25', 'Pay $25'],
    ['$1,000', '1000', 'Pay $1000'],
    ['12.50', '12.50', 'Pay $12.50'],
    ['12.5', '12.5', 'Pay $12.5'],
    ['12.505', '12.50', 'Pay $12.50'],
    ['1.2.3', '1.23', 'Pay $1.23'],
    ['05', '05', 'Pay $05'],
    ['abc', '', 'Pay $0'],
  ])(
    'keeps the digits and one decimal point of %p',
    async (typed, value, label) => {
      const root = await openCard(typed);
      expect(byTestID(root, INPUT)[0].props.value).toBe(value);
      expect(texts(root)).toContain(label);
    },
  );

  it.each([
    ['', true],
    ['0', true],
    ['.', true],
    ['.5', true],
    ['0.99', true],
    ['1', false],
    ['12.50', false],
  ])('disables Pay for %p: %p', async (typed, disabled) => {
    const root = await openCard(typed);
    expect(payDisabled(root)).toBe(disabled);
  });
});

describe('GroupDonationScreen — card payment', () => {
  it('creates the intent in cents and opens the payment sheet', async () => {
    mockState.userData = {customerId: 'cus_1'};
    const root = await openCard('25');
    await pay(root);
    expect(mockHttpsCallable).toHaveBeenCalledWith('createStripePaymentIntent');
    expect(mockCallable).toHaveBeenCalledWith({groupId: 'g1', amount: 2500});
    expect(mockInitPaymentSheet).toHaveBeenCalledWith({
      merchantDisplayName: 'Homegroups',
      customerId: 'cus_1',
      paymentIntentClientSecret: 'pi_secret',
      allowsDelayedPaymentMethods: false,
      returnURL: 'homegroups-app://stripe-redirect',
      defaultBillingDetails: {},
    });
    expect(mockPresentPaymentSheet).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['12.50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['19.99', 1999],
    ['05', 500],
    // A comma-decimal region's iOS decimal pad types ",".
    ['9,99', 999],
    ['12,5', 1250],
    // Arabic and Persian keyboards: "٫" is the decimal point, and digits may
    // be Arabic-Indic or Persian. "12٫50" must not become $1250.
    ['12٫50', 1250],
    ['١٢٫٥٠', 1250],
    ['۱۲٫۵۰', 1250],
    ['١٬٠٠٠', 100000],
  ])('charges %p as %p cents', async (typed, cents) => {
    const root = await openCard(typed);
    await pay(root);
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockCallable).toHaveBeenCalledWith({groupId: 'g1', amount: cents});
  });

  it('records a decimal amount as dollars and cents', async () => {
    const root = await openCard('12.50');
    await pay(root);
    expect(completeDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 12.5,
      donationId: 'don_1',
    });
  });

  it('passes no customer when the user has none', async () => {
    const root = await openCard();
    await pay(root);
    expect(mockInitPaymentSheet.mock.calls[0][0].customerId).toBeUndefined();
  });

  // The thank-you text is pinned as-is: the amount resets to '10' before it
  // renders, so a card donation always reads "$10".
  it('completes the donation in dollars and goes back after 2s', async () => {
    const root = await openCard('25');
    await pay(root);
    expect(completeDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 25,
      donationId: 'don_1',
    });
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({type: 'groups/completeDonation'}),
    );
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Thank You!',
        'Your donation of $10 has been processed successfully.',
      ]),
    );
    advance(1999);
    expect(mockGoBack).not.toHaveBeenCalled();
    advance(1);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('shows a spinner and disables Pay while working', async () => {
    mockCallable.mockReturnValue(new Promise(() => {}));
    const root = await openCard();
    await tap(root, PAY);
    expect(payDisabled(root)).toBe(true);
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(1);
    expect(texts(root)).not.toContain('Pay $10');
  });

  it.each([{clientSecret: 's'}, {donationId: 'd'}, {}])(
    'stops when the server returns %p',
    async data => {
      mockCallable.mockResolvedValue({data});
      const root = await openCard();
      await pay(root);
      expect(texts(root)).toContain(
        'Failed to get payment details from server.',
      );
      expect(mockInitPaymentSheet).not.toHaveBeenCalled();
      expect(payDisabled(root)).toBe(false);
    },
  );

  it.each([
    [new Error('boom'), 'boom'],
    [{}, 'Could not initiate donation. Please try again.'],
  ])('shows a failed intent (%p)', async (err, message) => {
    mockCallable.mockRejectedValue(err);
    const root = await openCard();
    await pay(root);
    expect(texts(root)).toContain(message);
    expect(mockInitPaymentSheet).not.toHaveBeenCalled();
    expect(payDisabled(root)).toBe(false);
  });

  it('shows a sheet setup error and does not present it', async () => {
    mockInitPaymentSheet.mockResolvedValue({error: {message: 'bad config'}});
    const root = await openCard();
    await pay(root);
    expect(texts(root)).toContain('Error initializing payment: bad config');
    expect(mockPresentPaymentSheet).not.toHaveBeenCalled();
    expect(completeDonation).not.toHaveBeenCalled();
  });

  it('shows a cancelled sheet as a payment error', async () => {
    mockPresentPaymentSheet.mockResolvedValue({
      error: {code: 'Canceled', message: 'The payment flow has been canceled'},
    });
    const root = await openCard();
    await pay(root);
    expect(texts(root)).toContain(
      'Payment Error: The payment flow has been canceled',
    );
    expect(completeDonation).not.toHaveBeenCalled();
    expect(texts(root)).not.toContain('Thank You!');
    expect(payDisabled(root)).toBe(false);
  });

  it.each([
    [new Error('crash'), 'crash'],
    [{}, 'An error occurred during payment'],
  ])('shows a thrown sheet error (%p)', async (err, message) => {
    mockPresentPaymentSheet.mockRejectedValue(err);
    const root = await openCard();
    await pay(root);
    expect(texts(root)).toContain(message);
    expect(completeDonation).not.toHaveBeenCalled();
  });

  it('clears the error when the amount is edited', async () => {
    mockCallable.mockRejectedValue(new Error('boom'));
    const root = await openCard();
    await pay(root);
    await typeInto(root, INPUT, '11');
    expect(texts(root)).not.toContain('boom');
  });
});

describe('GroupDonationScreen — Stripe redirect links', () => {
  it('completes the pending donation on a succeeded redirect', async () => {
    mockPresentPaymentSheet.mockReturnValue(new Promise(() => {}));
    const root = await openCard('40');
    await tap(root, PAY);
    await emitUrl(`${REDIRECT}succeeded`);
    expect(completeDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 40,
      donationId: 'don_1',
    });
    expect(texts(root)).toContain('Thank You!');
    advance(2000);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('records a decimal amount on a succeeded redirect', async () => {
    mockPresentPaymentSheet.mockReturnValue(new Promise(() => {}));
    const root = await openCard('12.5');
    await tap(root, PAY);
    expect(mockCallable).toHaveBeenCalledWith({groupId: 'g1', amount: 1250});
    await emitUrl(`${REDIRECT}succeeded`);
    expect(completeDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 12.5,
      donationId: 'don_1',
    });
  });

  // 3-D Secure: Stripe's return link can arrive while the sheet is still
  // open, and the sheet then resolves as succeeded too. That is one payment,
  // so it is completed (and the treasury credited) once, and the screen goes
  // back once.
  it('completes once when the redirect and the sheet both succeed', async () => {
    let finishSheet!: (result: {error?: undefined}) => void;
    mockPresentPaymentSheet.mockReturnValue(
      new Promise(resolve => {
        finishSheet = resolve;
      }),
    );
    const root = await openCard('40');
    await tap(root, PAY);
    await emitUrl(`${REDIRECT}succeeded`);
    await act(async () => {
      finishSheet({});
      await new Promise(resolve => setImmediate(resolve));
    });
    expect(completeDonation).toHaveBeenCalledTimes(1);
    expect(completeDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 40,
      donationId: 'don_1',
    });
    expect(texts(root)).toContain('Thank You!');
    expect(texts(root)).not.toContain(
      'Error completing donation: Missing donation ID',
    );
    advance(2000);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('shows a failed redirect and re-enables Pay', async () => {
    mockPresentPaymentSheet.mockReturnValue(new Promise(() => {}));
    const root = await openCard();
    await tap(root, PAY);
    await emitUrl(`${REDIRECT}failed`);
    expect(texts(root)).toContain(
      'Payment was cancelled or failed. Please try again.',
    );
    expect(payDisabled(root)).toBe(false);
    expect(completeDonation).not.toHaveBeenCalled();
  });

  // Changed on purpose: with no payment in flight a return link cannot be
  // this app's, so it is ignored (it used to show "Missing donation ID").
  it('ignores a succeeded redirect with no donation started', async () => {
    const root = await openCard();
    await emitUrl(`${REDIRECT}succeeded`);
    expect(texts(root)).not.toContain(
      'Error completing donation: Missing donation ID',
    );
    expect(texts(root)).not.toContain('Thank You!');
    expect(completeDonation).not.toHaveBeenCalled();
  });

  // Changed on purpose: it used to keep the link's error for the card form.
  it('ignores a redirect on the options screen', async () => {
    withGroup({}, 'acct_1');
    const root = await render();
    await emitUrl(`${REDIRECT}canceled`);
    await press(root, 'stripe-option-button');
    expect(texts(root)).not.toContain(
      'Payment was cancelled or failed. Please try again.',
    );
  });

  it('ignores links that are not Stripe redirects', async () => {
    const root = await openCard();
    await emitUrl('homegroups-app://group-overview?redirect_status=failed');
    expect(texts(root)).not.toContain(
      'Payment was cancelled or failed. Please try again.',
    );
  });
});
