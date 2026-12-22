import { loadStripe } from '@stripe/stripe-js';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from './firebase';
import { logger } from './logger';

let stripePromise;

/**
 * Stripe.js loaded with the publishable key the backend hands out
 * (getStripePublishableKey), so the site always pays through the same account
 * and mode as the functions it calls; a build-time key once drifted to another
 * account. One promise per page load, so <Elements stripe={getStripe()}> sees
 * a stable prop. It resolves null if the key can't be loaded; Stripe hooks
 * then return null and checkout stays disabled.
 */
export function getStripe() {
  if (!stripePromise) {
    stripePromise = httpsCallable(
      getFunctions(app),
      'getStripePublishableKey',
    )({})
      .then(({ data }) => {
        const key = data?.publishableKey;
        if (typeof key !== 'string' || !/^pk_(live|test)_/.test(key)) {
          throw new Error('Stripe publishable key has an unexpected shape');
        }
        return loadStripe(key);
      })
      .catch((error) => {
        logger.warn('Loading the Stripe publishable key', error);
        return null;
      });
  }
  return stripePromise;
}
