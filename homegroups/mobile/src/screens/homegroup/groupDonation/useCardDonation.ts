import {useEffect, useRef, useState} from 'react';
import {Linking} from 'react-native';
import {useStripe} from '@stripe/stripe-react-native';
import {
  STRIPE_NOT_READY_MESSAGE,
  useStripeReady,
} from '../../../hooks/stripeReady';
import {completeDonation} from '../../../store/slices/groupsSlice';
import {useAppDispatch} from '../../../store';
import {parseDeepLinkUrl} from '../../../utils/url';
import {logger} from '../../../utils/logger';
import {
  DEFAULT_CARD_AMOUNT,
  canPayByCard,
  messageOf,
  parseCardDollars,
  sanitizeCardAmount,
  toCardCents,
} from './groupDonationRules';
import {
  redirectMatches,
  requestPaymentIntent,
  runPaymentSheet,
} from './paymentSheet';

type Attempt = {donationId: string; secret: string};

type Options = {
  groupId: string;
  customerId: string | undefined;
  onSuccess: (shownAmount: string) => void;
};

/** A one-time card donation through the group's Stripe Connect account. */
export function useCardDonation({groupId, customerId, onSuccess}: Options) {
  const dispatch = useAppDispatch();
  const stripe = useStripe();
  const stripeReady = useStripeReady();
  const [amount, setAmount] = useState(DEFAULT_CARD_AMOUNT);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The payment in flight: set once its intent exists, cleared when it
  // completes or the sheet ends without paying.
  const attempt = useRef<Attempt | null>(null);
  // With 3-D Secure, Stripe's return link and the payment sheet both report
  // the same payment as succeeded; only the first report completes it.
  const completedIds = useRef(new Set<string>());

  const complete = (currentDonationId: string | null) => {
    setLoading(false);
    if (!currentDonationId) {
      logger.error('Completing a donation with no donation ID');
      setError('Error completing donation: Missing donation ID');
      return;
    }
    if (completedIds.current.has(currentDonationId)) {
      return;
    }
    completedIds.current.add(currentDonationId);
    attempt.current = null;
    dispatch(
      completeDonation({
        groupId,
        amount: parseCardDollars(amount),
        donationId: currentDonationId,
      }),
    );
    // Pinned as-is: the amount resets before the thank-you screen renders,
    // so it always reads $10 after a card donation.
    setAmount(DEFAULT_CARD_AMOUNT);
    onSuccess(DEFAULT_CARD_AMOUNT);
  };

  const fetchIntent = async () => {
    const cents = toCardCents(amount);
    if (cents === null) {
      setError('Minimum donation is $0.50');
      return null;
    }
    try {
      const intent = await requestPaymentIntent(groupId, cents);
      attempt.current = intent;
      return intent;
    } catch (err: unknown) {
      logger.error('Creating a Stripe payment intent', err);
      setError(
        messageOf(err) || 'Could not initiate donation. Please try again.',
      );
      return null;
    }
  };

  const pay = async () => {
    if (!stripeReady) {
      setError(STRIPE_NOT_READY_MESSAGE);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const intent = await fetchIntent();
      if (!intent) {
        setLoading(false);
        return;
      }
      const sheetError = await runPaymentSheet(
        stripe,
        customerId,
        intent.secret,
      );
      if (sheetError) {
        attempt.current = null;
        setError(sheetError);
        setLoading(false);
      } else {
        complete(intent.donationId);
      }
    } catch (err: unknown) {
      attempt.current = null;
      setError(messageOf(err) || 'An error occurred during payment');
      setLoading(false);
    }
  };

  // Stripe's return URL brings the redirect status back as a deep link. Any
  // app can open that link, so it counts only while a payment is in flight
  // and only if it names that payment.
  const onRedirect = useRef((_url: string) => {});
  onRedirect.current = (url: string) => {
    if (!url.includes('stripe-redirect')) {
      return;
    }
    const {params} = parseDeepLinkUrl(url);
    const current = attempt.current;
    if (!current || !redirectMatches(params, current.secret)) {
      logger.warn('Ignoring a Stripe return link for no payment in flight');
      return;
    }
    if (params.redirect_status === 'succeeded') {
      complete(current.donationId);
    } else {
      setError('Payment was cancelled or failed. Please try again.');
      setLoading(false);
    }
  };
  useEffect(() => {
    const subscription = Linking.addEventListener('url', event =>
      onRedirect.current(event.url),
    );
    return () => subscription.remove();
  }, []);

  return {
    amount,
    changeAmount: (text: string) => {
      setError(null);
      setAmount(sanitizeCardAmount(text));
    },
    loading,
    error,
    canPay: canPayByCard(amount),
    pay,
  };
}
