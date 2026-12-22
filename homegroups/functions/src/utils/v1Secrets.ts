/**
 * Secrets for gen-1 functions, bound per function with
 * `functionsV1.runWith({ secrets })`. setGlobalOptions in index.ts covers only
 * v2 functions; without this, a gen-1 function sees only the plaintext env an
 * old deploy left behind.
 */

// What utils/stripe needs (it requires RATS_API_KEY before creating a client).
export const STRIPE_V1_SECRETS = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  'STRIPE_PUBLISHABLE_KEY',
  'STRIPE_PRODUCT_ID_GROUP',
  'STRIPE_PRODUCT_ID_INTERGROUP_A',
  'STRIPE_PRODUCT_ID_INTERGROUP_B',
  'RATS_API_KEY',
];

export const MAPS_V1_SECRETS = ['GOOGLE_MAPS_API_KEY'];
