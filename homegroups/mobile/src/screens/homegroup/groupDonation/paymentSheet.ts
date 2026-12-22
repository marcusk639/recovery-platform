import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import type {useStripe} from '@stripe/stripe-react-native';

type Stripe = Pick<
  ReturnType<typeof useStripe>,
  'initPaymentSheet' | 'presentPaymentSheet'
>;

const RETURN_URL = 'homegroups-app://stripe-redirect';

/** Creates the donation's PaymentIntent on the group's Connect account. */
export async function requestPaymentIntent(groupId: string, cents: number) {
  const createPaymentIntent = httpsCallable<
    unknown,
    {clientSecret?: string; donationId?: string}
  >(getFunctions(), 'createStripePaymentIntent');
  const response = await createPaymentIntent({groupId, amount: cents});

  const secret = response?.data?.clientSecret;
  const donationId = response?.data?.donationId;
  if (!secret || !donationId) {
    throw new Error('Failed to get payment details from server.');
  }
  return {secret, donationId};
}

/**
 * Whether Stripe's return link is for the payment with this client secret.
 * Stripe appends `payment_intent` and `payment_intent_client_secret` to the
 * return URL. The link must carry at least one, and every one it carries
 * must name this payment: any app can open a bare
 * homegroups-app://stripe-redirect?redirect_status=succeeded.
 */
export function redirectMatches(
  params: Record<string, string>,
  clientSecret: string,
): boolean {
  const intentId = clientSecret.split('_secret_')[0];
  const {payment_intent: id, payment_intent_client_secret: secret} = params;
  if (id === undefined && secret === undefined) {
    return false;
  }
  return (
    (id === undefined || id === intentId) &&
    (secret === undefined || secret === clientSecret)
  );
}

/**
 * Sets up and shows Stripe's payment sheet. Resolves null once the payment
 * succeeds, or the message to show after a setup error or a declined or
 * cancelled payment.
 */
export async function runPaymentSheet(
  stripe: Stripe,
  customerId: string | undefined,
  clientSecret: string,
): Promise<string | null> {
  const {error: initError} = await stripe.initPaymentSheet({
    merchantDisplayName: 'Homegroups',
    customerId: customerId,
    paymentIntentClientSecret: clientSecret,
    allowsDelayedPaymentMethods: false,
    returnURL: RETURN_URL,
    defaultBillingDetails: {},
  });
  if (initError) {
    return `Error initializing payment: ${initError.message}`;
  }

  const {error: presentError} = await stripe.presentPaymentSheet();
  if (presentError) {
    return `Payment Error: ${presentError.message}`;
  }
  return null;
}
