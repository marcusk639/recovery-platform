/**
 * Secret Manager secrets bound to every function (setGlobalOptions in
 * index.ts). Firebase injects each as process.env.<NAME> at startup, which is
 * where utils/stripe.ts and the other config read them. A name left out here
 * is undefined in production even if the secret exists.
 *
 * The publishable key and the STRIPE_PRODUCT_ID_* values are not secret, but
 * they live in Secret Manager next to the key they must match (live values
 * for the live key, from the same account), and binding them here gives every
 * function the same value at the same version, with no committed .env.
 */
export const RUNTIME_SECRET_NAMES = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  'STRIPE_PUBLISHABLE_KEY',
  'STRIPE_PRODUCT_ID_GROUP',
  'STRIPE_PRODUCT_ID_INTERGROUP_A',
  'STRIPE_PRODUCT_ID_INTERGROUP_B',
  'SENDGRID_API_KEY',
  'RATS_API_KEY',
  'GOOGLE_MAPS_API_KEY',
] as const;
