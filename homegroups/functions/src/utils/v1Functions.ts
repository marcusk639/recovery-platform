import * as functionsV1 from "firebase-functions/v1";
import { RUNTIME_SECRET_NAMES } from "./runtimeSecrets";

/**
 * The firebase-functions/v1 builder with the secrets every function binds.
 * setGlobalOptions in index.ts reaches 2nd-gen functions only, so without
 * this a 1st-gen trigger gets no secrets: in Dec 2026 they still ran on
 * plain-text copies left by old deploys, including STRIPE_TEST_SECRET_KEY,
 * which put them in Stripe test mode while everything else ran live.
 */
export const functionsV1WithSecrets = functionsV1.runWith({
  secrets: [...RUNTIME_SECRET_NAMES],
});
