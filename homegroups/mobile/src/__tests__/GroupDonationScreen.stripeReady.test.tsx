import {
  mockCallable,
  mockInitPaymentSheet,
  press,
  render,
  setUp,
  tap,
  texts,
  withGroup,
} from './groupDonationHarness';

// Until the app has Stripe's publishable key, a card donation must not
// create a PaymentIntent (it would be left unpaid) or open the sheet.
let mockStripeReady = false;
jest.mock('../hooks/stripeReady', () => ({
  ...jest.requireActual('../hooks/stripeReady'),
  useStripeReady: () => mockStripeReady,
}));

setUp();

async function openCard() {
  withGroup({venmo: 'alice'}, 'acct_1');
  const root = await render();
  await press(root, 'stripe-option-button');
  return root;
}

describe('GroupDonationScreen — before Stripe is set up', () => {
  it('creates no PaymentIntent, opens no sheet, and says payments are loading', async () => {
    mockStripeReady = false;
    const root = await openCard();
    await tap(root, 'stripe-payment-button');
    expect(mockCallable).not.toHaveBeenCalled();
    expect(mockInitPaymentSheet).not.toHaveBeenCalled();
    expect(texts(root)).toContain(
      'Payments are still loading. Check your connection and try again in a moment.',
    );
  });

  it('asks the server for a PaymentIntent once Stripe is ready', async () => {
    mockStripeReady = true;
    mockCallable.mockReturnValue(new Promise(() => {}));
    const root = await openCard();
    await tap(root, 'stripe-payment-button');
    expect(mockCallable).toHaveBeenCalledTimes(1);
  });
});
