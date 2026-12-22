import { useEffect, useState } from "react";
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

/** True once Stripe failed to load, so a page can say payments are unavailable. */
export function useStripeUnavailable() {
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    getStripe().then((stripe) => {
      if (active && !stripe) {
        setUnavailable(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  return unavailable;
}

export const STRIPE_UNAVAILABLE_MESSAGE =
  "Payments are unavailable right now. Please reload the page and try again.";
