import {Alert} from 'react-native';
import {
  createGroup,
  mockCreatePaymentMethod,
  render,
  setUp,
  submit,
  toStep4,
} from './createGroupHarness';

// Until the app has Stripe's publishable key, the native SDK is not set up
// and creating a payment method can crash it (Android). Create Group must
// stop before touching Stripe or the server, and say why.
let mockStripeReady = false;
jest.mock('../hooks/stripeReady', () => ({
  ...jest.requireActual('../hooks/stripeReady'),
  useStripeReady: () => mockStripeReady,
}));

setUp();

describe('CreateGroupScreen — before Stripe is set up', () => {
  it('neither creates a payment method nor a group, and says payments are loading', async () => {
    mockStripeReady = false;
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
    expect(createGroup).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      'Payments unavailable',
      'Payments are still loading. Check your connection and try again in a moment.',
    );
  });

  it('creates the payment method once Stripe is ready', async () => {
    mockStripeReady = true;
    mockCreatePaymentMethod.mockImplementation(() => new Promise(() => {}));
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
  });
});
