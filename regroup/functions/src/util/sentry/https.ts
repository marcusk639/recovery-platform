/**
 * `firebase-functions/v2/https` with onCall and onRequest wrapped for Sentry
 * (./reporting.ts). Define callables and HTTP functions from this module, not
 * from firebase-functions directly; everything else (HttpsError, types) is
 * re-exported unchanged. `sentryWiring.test.ts` fails on a direct import.
 */
import * as https from 'firebase-functions/v2/https';
import { wrapTriggerFactory } from './reporting';

export * from 'firebase-functions/v2/https';

export const onCall: typeof https.onCall = wrapTriggerFactory('callable', () => https.onCall);
export const onRequest: typeof https.onRequest = wrapTriggerFactory('http', () => https.onRequest);
