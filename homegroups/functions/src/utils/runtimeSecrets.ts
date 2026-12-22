/**
 * Secret Manager secrets bound to every function (setGlobalOptions in
 * index.ts). Firebase injects each as process.env.<NAME> at startup, which is
 * where utils/stripe.ts and the other config read them. A name left out here
 * is undefined in production even if the secret exists.
 *
 * STRIPE_PRODUCT_ID_GROUP is not secret, but it lives in Secret Manager next
 * to the key it must match (a live product for the live key), and binding it
 * here gives every function the same value at the same version.
 */
export const RUNTIME_SECRET_NAMES = [
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_CONNECT_WEBHOOK_SECRET",
  "STRIPE_PRODUCT_ID_GROUP",
  "SENDGRID_API_KEY",
  "RATS_API_KEY",
  "GOOGLE_MAPS_API_KEY",
] as const;
