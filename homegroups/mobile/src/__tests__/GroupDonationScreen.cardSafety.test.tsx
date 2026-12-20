import {
  byTestID,
  completeDonation,
  emitUrl,
  mockCallable,
  mockPresentPaymentSheet,
  pressable,
  press,
  render,
  setUp,
  tap,
  texts,
  typeInto,
  withGroup,
} from './groupDonationHarness';

// The card donation's money-safety rules: which typed amounts are charged,
// and which Stripe return links count as this payment succeeding. The
// server credits the treasury; a success here only shows the thank-you.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const INPUT = 'donation-amount-input';
const PAY = 'stripe-payment-button';
const SECRET = 'pi_123_secret_abc';
const REDIRECT = 'homegroups-app://stripe-redirect?';

async function openCard(amount?: string) {
  withGroup({venmo: 'alice'}, 'acct_1');
  const root = await render();
  await press(root, 'stripe-option-button');
  if (amount !== undefined) {
    await typeInto(root, INPUT, amount);
  }
  return root;
}

/** Pays with the sheet left open, as during 3-D Secure. */
async function payWithSheetOpen(root: Root) {
  mockCallable.mockResolvedValue({
    data: {clientSecret: SECRET, donationId: 'don_1'},
  });
  mockPresentPaymentSheet.mockReturnValue(new Promise(() => {}));
  await tap(root, PAY);
}

const thanked = (root: Root) => texts(root).includes('Thank You!');

describe('GroupDonationScreen — pasted separators', () => {
  it.each([
    ['9٬99', 999],
    ['5،50', 550],
    ['۵/۵۰', 550],
    ['1 000', 100000],
  ])('charges %p as %p cents', async (typed, cents) => {
    const root = await openCard(typed);
    await press(root, PAY);
    expect(mockCallable).toHaveBeenCalledWith({groupId: 'g1', amount: cents});
  });

  it.each(['9 99', '9 99', '9 99', '1,5,0'])(
    'turns Pay off for the ambiguous %p',
    async typed => {
      const root = await openCard(typed);
      expect(byTestID(root, INPUT)[0].props.value).toBe('');
      expect(pressable(root, PAY).props.disabled).toBe(true);
    },
  );
});

describe('GroupDonationScreen — which return links complete the payment', () => {
  it('completes on a link naming this payment', async () => {
    const root = await openCard('40');
    await payWithSheetOpen(root);
    await emitUrl(
      `${REDIRECT}payment_intent=pi_123&payment_intent_client_secret=${SECRET}&redirect_status=succeeded`,
    );
    expect(completeDonation).toHaveBeenCalledTimes(1);
    expect(thanked(root)).toBe(true);
  });

  it.each([
    ['another payment', 'payment_intent=pi_999'],
    ['another client secret', 'payment_intent_client_secret=pi_123_secret_x'],
  ])('ignores a succeeded link for %s', async (_label, params) => {
    const root = await openCard('40');
    await payWithSheetOpen(root);
    await emitUrl(`${REDIRECT}${params}&redirect_status=succeeded`);
    expect(completeDonation).not.toHaveBeenCalled();
    expect(thanked(root)).toBe(false);
  });

  it('ignores a failed link for another payment', async () => {
    const root = await openCard('40');
    await payWithSheetOpen(root);
    await emitUrl(`${REDIRECT}payment_intent=pi_999&redirect_status=failed`);
    expect(texts(root)).not.toContain(
      'Payment was cancelled or failed. Please try again.',
    );
  });

  it.each([
    ['cancelled', {error: {code: 'Canceled', message: 'canceled'}}],
    ['declined', {error: {code: 'Failed', message: 'declined'}}],
  ])(
    'does not complete on a succeeded link after the sheet was %s',
    async (_label, result) => {
      mockCallable.mockResolvedValue({
        data: {clientSecret: SECRET, donationId: 'don_1'},
      });
      mockPresentPaymentSheet.mockResolvedValue(result);
      const root = await openCard('40');
      await press(root, PAY);
      await emitUrl(`${REDIRECT}redirect_status=succeeded`);
      expect(completeDonation).not.toHaveBeenCalled();
      expect(thanked(root)).toBe(false);
    },
  );

  it('does not complete on a succeeded link after the sheet threw', async () => {
    mockPresentPaymentSheet.mockRejectedValue(new Error('crash'));
    const root = await openCard('40');
    await press(root, PAY);
    await emitUrl(`${REDIRECT}redirect_status=succeeded`);
    expect(completeDonation).not.toHaveBeenCalled();
    expect(thanked(root)).toBe(false);
  });
});
