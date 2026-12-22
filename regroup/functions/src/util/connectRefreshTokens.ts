/**
 * Opaque refresh tokens for Stripe Connect onboarding (S12).
 *
 * Stripe sends an operator whose onboarding link expired (or was already
 * visited) to our refresh_url, in a browser that is usually not signed in to
 * Firebase: the app opens the link with Linking.openURL. So the refresh
 * endpoint cannot ask for an ID token. It used to take the house's raw
 * `stripeAccountId`, which every resident of the house can read on the house
 * doc, and mint a fresh `account_onboarding` AccountLink for it. Stripe's docs
 * say an Account Link "grants access to the account holder's personal
 * information. Authenticate the account in your application before redirecting
 * them to this URL" (docs.stripe.com/connect/hosted-onboarding): Stripe does
 * not promise to authenticate the holder for us.
 *
 * Instead, `connectStripeAccount` (which checks the caller is a house admin)
 * issues one of these tokens and puts it in the refresh_url. The refresh
 * endpoint accepts only a token it issued:
 *
 * - 32 random bytes, base64url. Only its sha256 is stored, as the doc id of
 *   server-only `connectRefreshTokens/{sha256}` (no client rule, so the rules
 *   deny every client), so the collection holds no usable token.
 * - Single use: consuming deletes it in a transaction, and the endpoint issues
 *   the next one for the next refresh_url.
 * - Short-lived: one hour from the authenticated call, and a token issued by a
 *   refresh keeps the first one's expiry, so a chain of refreshes cannot extend
 *   access past an hour without the operator reopening setup from the app.
 *
 * `expireAt` is also the field the Firestore TTL policy deletes on (in
 * mobile/firebase/firestore.indexes.json, as for `rateLimits`); without it,
 * unused tokens stay, harmless, once expired.
 */
import { createHash, randomBytes } from "crypto";
import * as admin from "firebase-admin";
import { Timestamp } from "firebase-admin/firestore";

export const CONNECT_REFRESH_TOKEN_COLLECTION = "connectRefreshTokens";
export const CONNECT_REFRESH_TOKEN_TTL_MS = 60 * 60 * 1000;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export interface ConnectRefreshGrant {
  houseId: string;
  stripeAccountId: string;
  /** The house admin whose authenticated call started this chain. */
  issuedBy: string;
  expiresAtMs: number;
}

interface Deps {
  db?: admin.firestore.Firestore;
  now?: number;
}

const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const tokenRef = (db: admin.firestore.Firestore, token: string) =>
  db.collection(CONNECT_REFRESH_TOKEN_COLLECTION).doc(hashToken(token));

/**
 * Stores a new token for the house's account and returns it. `expiresAtMs`
 * carries an earlier token's expiry forward; omitted, it is now + one hour.
 */
export async function issueConnectRefreshToken(
  input: Omit<ConnectRefreshGrant, "expiresAtMs"> & { expiresAtMs?: number },
  { db = admin.firestore(), now = Date.now() }: Deps = {},
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tokenRef(db, token).set({
    houseId: input.houseId,
    stripeAccountId: input.stripeAccountId,
    issuedBy: input.issuedBy,
    expireAt: Timestamp.fromMillis(
      input.expiresAtMs ?? now + CONNECT_REFRESH_TOKEN_TTL_MS,
    ),
  });
  return token;
}

/**
 * Deletes the token and returns what it grants, or null when it is malformed,
 * unknown, already used, expired or incomplete. A malformed token never reaches
 * Firestore.
 */
export async function consumeConnectRefreshToken(
  token: string,
  { db = admin.firestore(), now = Date.now() }: Deps = {},
): Promise<ConnectRefreshGrant | null> {
  if (!TOKEN_RE.test(token)) return null;
  const ref = tokenRef(db, token);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    tx.delete(ref);
    return parseGrant(snap.data(), now);
  });
}

function parseGrant(
  data: admin.firestore.DocumentData | undefined,
  now: number,
): ConnectRefreshGrant | null {
  const expireAt = data?.expireAt as { toMillis?: () => number } | undefined;
  const expiresAtMs =
    typeof expireAt?.toMillis === "function" ? expireAt.toMillis() : NaN;
  const { houseId, stripeAccountId, issuedBy } = data ?? {};
  if (
    typeof houseId !== "string" ||
    typeof stripeAccountId !== "string" ||
    typeof issuedBy !== "string" ||
    !(expiresAtMs > now)
  ) {
    return null;
  }
  return { houseId, stripeAccountId, issuedBy, expiresAtMs };
}
