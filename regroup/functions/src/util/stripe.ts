import { logger } from "firebase-functions";
import { HttpsError } from "firebase-functions/v2/https";
import Stripe from "stripe";
import { STRIPE_API_VERSION } from "./stripeApiVersion";
import { supportAddress } from "./supportAddress";

/**
 * Creates a Stripe client using the Secret Manager value injected at runtime.
 * Must only be called from within a function handler where the secret is
 * already available in process.env.
 */
export const createStripeClient = (): Stripe =>
  new Stripe(process.env.STRIPE_SECRET_KEY!, {
    apiVersion: STRIPE_API_VERSION,
  });

/**
 * Maps a Stripe API error to an appropriate Firebase HttpsError so clients
 * receive a meaningful error code rather than a generic `internal`.
 */
export function mapStripeError(err: unknown): HttpsError {
  // Guard against `Stripe.errors` being unavailable (e.g. under test harnesses
  // that fully mock the `stripe` module); fall back to duck-typing the error.
  const isStripeError = Stripe.errors?.StripeError
    ? err instanceof Stripe.errors.StripeError
    : typeof err === "object" &&
      err !== null &&
      typeof (err as { type?: unknown }).type === "string" &&
      (err as { type: string }).type.startsWith("Stripe");
  if (isStripeError) {
    const stripeErr = err as { type?: string; message?: string };
    const message = stripeErr.message ?? "Stripe error";
    switch (stripeErr.type) {
      case "StripeCardError":
        // Card declined, insufficient funds, etc. — surface to the user.
        return new HttpsError("failed-precondition", message);
      case "StripeInvalidRequestError":
        return new HttpsError("invalid-argument", message);
      case "StripeAuthenticationError":
        return new HttpsError(
          "unauthenticated",
          "Stripe authentication failed",
        );
      case "StripeRateLimitError":
        return new HttpsError(
          "resource-exhausted",
          "Stripe rate limit exceeded",
        );
      case "StripeConnectionError":
        return new HttpsError("unavailable", message);
      case "StripeAPIError":
        return new HttpsError("internal", message);
      default:
        return new HttpsError("internal", message);
    }
  }
  return new HttpsError("internal", "An unexpected error occurred");
}

/**
 * Returns true when a Stripe error indicates the referenced resource genuinely
 * no longer exists (`resource_missing`). Used to distinguish a deleted
 * subscription/item from transient failures (rate limit, network) so callers
 * only fall back to local-only state when Stripe truly has nothing to update.
 */
/**
 * True for v1's 403 `account_invalid`. Stripe returns it both for a deleted
 * account and for a key that cannot see the account, so it is NOT proof the
 * account is gone — only that retrying will not help.
 */
export function isAccountInvalid(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "account_invalid"
  );
}

export function isResourceMissing(err: unknown): boolean {
  // Duck-typed rather than `instanceof Stripe.errors.StripeError` so it also
  // works under test harnesses that fully mock the `stripe` module.
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { type?: unknown }).type === "StripeInvalidRequestError" &&
    (err as { code?: unknown }).code === "resource_missing"
  );
}

/** HTTP statuses for which Stripe did not act on the request at all. */
const REFUSED_STATUSES = new Set([400, 402, 404]);
const REFUSAL_TYPES = new Set(["StripeCardError", "StripeInvalidRequestError"]);

/**
 * True when Stripe refused a request outright: a card or invalid-request error
 * answered with 400, 402 or 404 (a card declined as the customer is created, a
 * customer Stripe no longer has, an archived or unknown price). Such a request
 * made nothing, so a subscription create that failed this way left no
 * subscription. The subscription creates here set no payment_behavior, so a
 * failed first payment is not a 402: Stripe's default (allow_incomplete) makes
 * an `incomplete` subscription and answers 200. Anything else is ambiguous and is
 * false: a 409 (`idempotency_key_in_use`: the same request may still be
 * running), 429, 5xx, a connection error or a timeout, and any error with no
 * HTTP status. Duck-typed, like isResourceMissing.
 */
export function isStripeRefusal(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const { type, statusCode, code } = err as { type?: unknown; statusCode?: unknown; code?: unknown };
  return (
    typeof type === "string" &&
    REFUSAL_TYPES.has(type) &&
    typeof statusCode === "number" &&
    REFUSED_STATUSES.has(statusCode) &&
    code !== "idempotency_key_in_use"
  );
}

/**
 * What the operator is told when Stripe refuses a checkout's or Reactivate's
 * request. Stripe's own message is not passed on: it can name prices, ids or
 * the email it was sent.
 */
export function stripeRefusalMessages(support: string = supportAddress()) {
  return {
    checkout: {
      card: "Your card was declined, and you have not been charged. Please try another card.",
      request: `We couldn't start your plan, and you have not been charged. Please try again with another card, or contact support at ${support} if this keeps happening.`,
      plan: `This plan can't be started right now, and you have not been charged. Please contact support at ${support}.`,
    },
    reactivate: {
      card: "The card on file was declined, and you have not been charged. Please update your card and try again.",
      request: `We couldn't restart your plan, and you have not been charged. Please check the card on file, or contact support at ${support} if this keeps happening.`,
      plan: `This plan can't be restarted right now, and you have not been charged. Please contact support at ${support}.`,
    },
  };
}

export type StripeRefusalFlow = keyof ReturnType<typeof stripeRefusalMessages>;

/**
 * A card error is the card's; an invalid request about the subscription's
 * items, the price above all (archived, or an id Stripe doesn't have), is
 * Regroup's configuration, which another card can't fix; any other invalid
 * request may be.
 */
function refusalMessage(
  e: { type: string; param?: string },
  messages: { card: string; request: string; plan: string },
): string {
  if (e.type === "StripeCardError") return messages.card;
  if (e.param && /^items\b|price/.test(e.param)) return messages.plan;
  return messages.request;
}

/**
 * A Stripe refusal (isStripeRefusal) as a failed-precondition with a message
 * for the operator, logged at ERROR with what support needs to find it in
 * Stripe (the request id) and never its message, which can carry the email.
 * Null for anything else, which the caller rethrows as it is: an unknown error
 * or a Stripe 5xx stays `internal`.
 */
export function stripeRefusalError(
  err: unknown,
  flow: StripeRefusalFlow,
  userId: string,
): HttpsError | null {
  if (!isStripeRefusal(err)) return null;
  const e = err as { type: string; statusCode: number; code?: string; decline_code?: string; param?: string; requestId?: string };
  logger.error("Stripe refused the request; nothing was created", {
    flow,
    userId,
    type: e.type,
    statusCode: e.statusCode,
    ...(e.code ? { code: e.code } : {}),
    ...(e.decline_code ? { declineCode: e.decline_code } : {}),
    ...(e.param ? { param: e.param } : {}),
    ...(e.requestId ? { requestId: e.requestId } : {}),
  });
  const messages = stripeRefusalMessages()[flow];
  return new HttpsError("failed-precondition", refusalMessage(e, messages));
}
