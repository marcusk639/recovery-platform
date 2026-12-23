import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import { getPublishableKey } from '../utils/stripe';

// CONTRACT: read by the mobile useStripePublishableKey hook and the web
// lib/stripeClient.js; both initialise Stripe with `publishableKey`.
interface StripePublishableKey {
  publishableKey: string;
}

/**
 * The Stripe publishable key that matches this deployment's secret key, so
 * every app build pays through the same account and mode as the server.
 * Unauthenticated on purpose: a publishable key is public, and the app sets
 * Stripe up before anyone signs in.
 */
export const getStripePublishableKey = onCall(
  { cpu: 0.5, memory: '256MiB', timeoutSeconds: 10, region: 'us-central1' },
  async (): Promise<StripePublishableKey> => {
    try {
      return { publishableKey: getPublishableKey() };
    } catch (error) {
      logger.error('Stripe publishable key is misconfigured:', error);
      throw new HttpsError('failed-precondition', 'Payments are not configured.');
    }
  },
);
