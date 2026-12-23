import { useEffect, useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { onAuthStateChanged } from 'firebase/auth';
import { app, auth } from './firebase';
import { logger } from './logger';

// Mirrors formatAnnualPrice in mobile's groupOverviewRules.ts; the two
// packages share no code.

/** "$24" or "$12.50" for US dollars; other currencies as "20.00 EUR". */
export function formatPriceAmount({ unitAmount, currency }) {
  const major = unitAmount / 100;
  if (currency.toLowerCase() === 'usd') {
    return `$${Number.isInteger(major) ? major : major.toFixed(2)}`;
  }
  return `${major.toFixed(2)} ${currency.toUpperCase()}`;
}

export function formatAnnualPrice(price) {
  return `${formatPriceAmount(price)}/year`;
}

const isPrice = (data) =>
  typeof data?.unitAmount === 'number' && typeof data?.currency === 'string';

// Statuses in which the group's own subscription keeps billing (the Billing
// page offers "Manage Billing" for exactly these). Any other status means a
// new subscription, which charges the current price.
const KEEPS_OWN_PRICE = new Set(['active', 'trialing', 'past_due', 'incomplete']);

/**
 * The price on a group's own subscription, from getGroupSubscriptionInfo's
 * planPrice. Null when unknown or when the group would have to subscribe
 * again (canceled, unpaid, expired): that charges the current price instead.
 */
export function planPriceOf(subscriptionInfo) {
  const plan = subscriptionInfo?.planPrice;
  if (!KEEPS_OWN_PRICE.has(subscriptionInfo?.subscriptionStatus)) {
    return null;
  }
  return isPrice(plan) && typeof plan.interval === 'string' ? plan : null;
}

/** "$24/year", or "$2/month" for a plan billed monthly. */
export function formatPlanPrice(plan) {
  return `${formatPriceAmount(plan)}/${plan.interval}`;
}

/**
 * The annual group price checkout charges, loaded once `enabled` is true
 * (the callable needs a signed-in user). `failed` means it could not be
 * loaded; callers must not take payment without showing a price.
 */
export function useGroupSubscriptionPrice(enabled) {
  const [state, setState] = useState({ price: null, failed: false });

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let active = true;
    httpsCallable(
      getFunctions(app),
      'getGroupSubscriptionPrice',
    )({})
      .then(({ data }) => {
        if (active) {
          setState(isPrice(data) ? { price: data, failed: false } : { price: null, failed: true });
        }
      })
      .catch((error) => {
        logger.warn('Loading group subscription price', error);
        if (active) {
          setState({ price: null, failed: true });
        }
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return state;
}

/**
 * useGroupSubscriptionPrice for pages anyone can open (pricing, intergroups).
 * The callable needs a signed-in user, so a signed-out visitor gets
 * { price: null, failed: false }: show no number rather than a made-up one.
 */
export function useGroupSubscriptionPriceIfSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => onAuthStateChanged(auth, (user) => setSignedIn(Boolean(user))), []);
  return useGroupSubscriptionPrice(signedIn);
}
