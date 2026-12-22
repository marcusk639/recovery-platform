import {createContext, useContext} from 'react';

/**
 * Whether the Stripe SDK has its publishable key. App provides it; until it
 * is true, payment flows must not call Stripe (the native SDK isn't set up
 * and can crash) or create anything on the server. Outside a provider
 * (screen tests) payments are assumed ready.
 */
export const StripeReadyContext = createContext(true);

export const useStripeReady = () => useContext(StripeReadyContext);

export const STRIPE_NOT_READY_MESSAGE =
  'Payments are still loading. Check your connection and try again in a moment.';
