/**
 * Stripe Connect HTTP handlers (Cloud Functions v2 `onRequest`).
 *
 * - stripeConnectReauth: Stripe redirects here when a Connect onboarding link
 *   expires before the user completes verification. Given a refresh token
 *   that connectStripeAccount issued, it generates a fresh AccountLink and
 *   redirects the user back to Stripe.
 *
 * - stripeConnectReturn: Stripe redirects here after the user completes (or
 *   abandons) the Stripe-hosted onboarding flow. This endpoint displays a
 *   confirmation page or redirects back into the mobile deep-link.
 *
 * NOTE: onboardStripeConnectUser was the legacy web-based standard-account
 * onboarding endpoint. It has been removed — see FUNCTION_AUDIT.md. The
 * replacement callable function `connectStripeAccount` (in
 * src/callable/payments.ts) handles house account onboarding (Accounts v1
 * by default, v2 behind CONNECT_ACCOUNTS_API) for the React Native app.
 */

import { onRequest } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { STRIPE_SECRET_KEY } from "../config";
import * as admin from "firebase-admin";
import Stripe from "stripe";
import { createStripeClient } from "../util/stripe";
import { connectRefreshUrl, connectReturnUrl } from "../util/connectUrls";
import {
  consumeConnectRefreshToken,
  issueConnectRefreshToken,
  type ConnectRefreshGrant,
} from "../util/connectRefreshTokens";
import { isHouseAdmin, type HouseAdminFields } from "../util/houseAuth";

// Lazily instantiated to avoid constructing the Stripe client at module load
// (Firebase source analysis loads modules without secrets bound, so eager
// `createStripeClient()` would throw on an empty key). Memoized on first use.
let _stripe: Stripe | undefined;
const getStripe = (): Stripe => (_stripe ??= createStripeClient());

// ---------------------------------------------------------------------------
// stripeConnectReauth
// ---------------------------------------------------------------------------
// Stripe redirects to this URL when an AccountLink expires (or was already
// visited) before the operator finishes onboarding. The browser is usually not
// signed in to Firebase, so the endpoint stays public, but it accepts only an
// opaque, single-use, one-hour token that connectStripeAccount issued to an
// authenticated house admin (util/connectRefreshTokens.ts). S12: it used to
// take the raw stripeAccountId, which every resident can read on the house doc,
// and hand anyone holding it an onboarding link for the house's account.
// Stripe's docs leave authenticating the holder to the platform.
// ---------------------------------------------------------------------------

/** The operator-facing page for every refusal: setup restarts from the app. */
function renderReauthPage(heading: string): string {
  return (
    `<html><body><h2>${heading}</h2>` +
    "<p>Reopen Stripe setup from the Regroup app (House Settings, then " +
    "Stripe) to get a new link.</p></body></html>"
  );
}

const LINK_EXPIRED = "This setup link has expired.";

/**
 * The account the token grants, or the status and page to refuse with. The
 * house must still hold that account (not disconnected or replaced since), and
 * whoever started setup must still be a house admin.
 */
async function resolveGrant(
  token: string,
): Promise<
  | { grant: ConnectRefreshGrant }
  | { refuse: { status: number; heading: string; reason: string } }
> {
  const grant = await consumeConnectRefreshToken(token);
  if (!grant) {
    return { refuse: { status: 410, heading: LINK_EXPIRED, reason: "token" } };
  }
  const snap = await admin
    .firestore()
    .collection("houses")
    .doc(grant.houseId)
    .get();
  const house = snap.exists
    ? (snap.data() as HouseAdminFields & { stripeAccountId?: string })
    : undefined;
  if (!house || house.stripeAccountId !== grant.stripeAccountId) {
    return { refuse: { status: 410, heading: LINK_EXPIRED, reason: "account" } };
  }
  if (!isHouseAdmin(grant.issuedBy, house)) {
    return {
      refuse: {
        status: 403,
        heading: "Only house admins can set up Stripe.",
        reason: "not_admin",
      },
    };
  }
  return { grant };
}

/** Stripe errors worth one more try: network, rate limit, Stripe's own 5xx. */
function isTransientStripeError(err: unknown): boolean {
  const e = err as { type?: unknown; statusCode?: unknown } | null;
  if (
    e?.type === "StripeConnectionError" ||
    e?.type === "StripeAPIError" ||
    e?.type === "StripeRateLimitError"
  ) {
    return true;
  }
  return typeof e?.statusCode === "number" && (e.statusCode === 429 || e.statusCode >= 500);
}

/**
 * The token is already spent when this runs, so a transient Stripe failure is
 * retried once before the operator is sent back to the app. Creating a second
 * Account Link is harmless: only the one we redirect to is ever visited.
 */
async function createLinkRetryingOnce(
  params: Stripe.AccountLinkCreateParams,
): Promise<Stripe.AccountLink> {
  try {
    return await getStripe().accountLinks.create(params);
  } catch (err) {
    if (!isTransientStripeError(err)) throw err;
    return getStripe().accountLinks.create(params);
  }
}

export const stripeConnectReauth = onRequest(
  // A browser lands here from Stripe, unauthenticated; without this a deploy can
  // leave the service with no allUsers invoker and the redirect gets 403.
  { invoker: "public", secrets: [STRIPE_SECRET_KEY] },
  async (req, res) => {
    // The URL carries a token, and the redirect a fresh Account Link: neither
    // may be cached by Hosting's CDN or the browser, nor leak as a referrer.
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    const token = req.query.token;
    // A raw stripeAccountId (the pre-S12 link shape) is refused here too: it is
    // not a credential.
    if (typeof token !== "string" || token === "") {
      logger.warn("stripeConnectReauth: missing token");
      res.status(400).send(renderReauthPage("This setup link is not valid."));
      return;
    }

    // Never build the URLs from req.hostname. This endpoint is unauthenticated
    // and the Host header is attacker-supplied, so a spoofed Host would put an
    // attacker's origin into refresh_url / return_url and Stripe would send the
    // house operator there after onboarding. They come from deployment config.
    // Everything is inside the try: an uncaught throw (a missing
    // CONNECT_BASE_URL, a Firestore error) would reject the handler with an
    // unlogged generic 500.
    let step = "resolve";
    let houseId: string | undefined;
    try {
      const resolved = await resolveGrant(token);
      if ("refuse" in resolved) {
        const { status, heading, reason } = resolved.refuse;
        logger.warn("stripeConnectReauth: refused", { reason });
        res.status(status).send(renderReauthPage(heading));
        return;
      }
      const { grant } = resolved;
      houseId = grant.houseId;
      step = "config";
      const returnUrl = connectReturnUrl();
      // The next refresh gets the next token, with this chain's expiry.
      step = "issue_token";
      const nextToken = await issueConnectRefreshToken(grant);
      step = "stripe";
      const accountLink = await createLinkRetryingOnce({
        account: grant.stripeAccountId,
        refresh_url: connectRefreshUrl(nextToken),
        return_url: returnUrl,
        type: "account_onboarding",
      });

      logger.info("stripeConnectReauth: redirecting to fresh onboarding link", {
        houseId: grant.houseId,
        stripeAccountId: grant.stripeAccountId,
      });
      res.redirect(303, accountLink.url);
    } catch (err) {
      // Not the message: a Stripe error about refresh_url could echo the URL,
      // and with it a live token. The step and Stripe's request id say where
      // to look instead.
      const e = err as {
        name?: unknown;
        type?: unknown;
        code?: unknown;
        statusCode?: unknown;
        requestId?: unknown;
      } | null;
      logger.error("stripeConnectReauth: failed", {
        step,
        houseId,
        name: e?.name,
        type: e?.type,
        code: e?.code,
        statusCode: e?.statusCode,
        requestId: e?.requestId,
      });
      res
        .status(500)
        .send(renderReauthPage("We could not open Stripe setup."));
    }
  },
);

// ---------------------------------------------------------------------------
// stripeConnectReturn
// ---------------------------------------------------------------------------
// Stripe redirects here after the user completes or abandons onboarding. The
// handler is read-only: it reports the status the house already has and leaves
// syncing to the account.updated webhook (see the note inside the handler).
// ---------------------------------------------------------------------------

/**
 * The page Stripe returns an operator to after onboarding.
 *
 * Never claims success unconditionally. Stripe redirects here whenever the flow
 * ends, including when the operator abandoned it part-way, so "Stripe setup
 * complete" was wrong for every account that came back `pending` or
 * `restricted` — and those are exactly the accounts that then fail the
 * `stripeStatus === "active"` gate on rent collection, leaving an operator who
 * was told they were finished wondering why nothing works.
 *
 * Every other value gets the same neutral message: no account id on the
 * request, no house matching it, a failed read of the house, the
 * account.updated webhook not having landed yet, and `disconnected`.
 */
function renderReturnPage(status: string | undefined): string {
  const body =
    status === "active"
      ? "<h2>Stripe setup complete.</h2><p>Your house can now receive rent.</p>"
      : status === "restricted"
        ? "<h2>Stripe needs more information.</h2>" +
          "<p>Your account was created, but Stripe requires further details " +
          "before your house can receive rent. Reopen setup from the app to finish.</p>"
        : status === "pending"
          ? "<h2>Stripe is verifying your details.</h2>" +
            "<p>This usually takes a few minutes. You can close this window.</p>"
          : "<h2>Finishing setup.</h2>" +
            "<p>We are confirming your details with Stripe. You can close this " +
            "window and check your house settings in the app shortly.</p>";
  return `<html><body>${body}</body></html>`;
}

export const stripeConnectReturn = onRequest(
  { invoker: "public", secrets: [STRIPE_SECRET_KEY] },
  async (req, res) => {
    const stripeAccountId = req.query.stripeAccountId as string | undefined;

    logger.info("stripeConnectReturn: user returned from Stripe onboarding", {
      stripeAccountId: stripeAccountId ?? "unknown",
    });

    // Read-only by design. This endpoint is unauthenticated and reached by
    // redirect, and stripeAccountId is not a secret — firestore.rules lets any
    // resident of a house read houses/{houseId}, where the field lives. The
    // previous version retrieved the account from Stripe and wrote the result to
    // the house document on every hit, which handed anyone holding an account id
    // an unauthenticated write plus unbounded Stripe calls against a chosen
    // house, and let them choose WHEN a status refresh happened — which matters
    // because createPaymentIntent gates on house.stripeStatus === "active".
    //
    // Nothing is lost by dropping it: account.updated is handled
    // (stripeWebhook.ts) and re-reads authoritative v2 state, so the webhook is
    // the syncing path. The cost is that status can lag this page by the webhook
    // delivery, which is why the copy below never claims more than it knows.
    let status: string | undefined;
    if (stripeAccountId) {
      try {
        const snap = await admin
          .firestore()
          .collection("houses")
          .where("stripeAccountId", "==", stripeAccountId)
          .limit(1)
          .get();
        if (snap.empty) {
          logger.warn("stripeConnectReturn: no house found for account", {
            stripeAccountId,
          });
        } else {
          status = snap.docs[0].get("stripeStatus") as string | undefined;
        }
      } catch (err) {
        // Non-fatal: the page still renders, just without a status.
        logger.error("stripeConnectReturn: could not read house status", {
          stripeAccountId,
          err: (err as Error)?.message,
        });
      }
    }

    res.status(200).send(renderReturnPage(status));
  },
);
