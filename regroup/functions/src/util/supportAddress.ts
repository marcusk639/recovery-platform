import { logger } from "firebase-functions";
import { regroupEmail } from "./email";
import { isPlausibleEmail } from "./contactSubmission";

/**
 * Regroup's support address: where the website contact form goes
 * (triggers/firestore/contactEmail.ts) and the address the checkout and
 * Reactivate refusal messages name (util/stripe.ts). Defaults to
 * admin@regroup-app.com, the address the site's contact page, privacy policy
 * and terms publish. To change it, add SUPPORT_EMAIL to
 * scripts/stripe-prices.env: env:write copies every key into
 * functions/.env.<project>, which is never hand-edited.
 *
 * A plain env var, like the rest of this codebase's config, not a
 * `defineString` param: the CLI resolves a param only from a .env file and
 * otherwise prompts, so a non-interactive deploy (no TTY, --non-interactive,
 * or an agent) would fail for every function in the codebase.
 *
 * Read on every call, never at module load. A value that isn't an email falls
 * back to the default and is logged (without the value).
 */
export function supportAddress(): string {
  const configured = (process.env.SUPPORT_EMAIL ?? "").trim();
  if (configured === "") return regroupEmail;
  if (isPlausibleEmail(configured)) return configured;
  logger.error("support_address.invalid");
  return regroupEmail;
}
