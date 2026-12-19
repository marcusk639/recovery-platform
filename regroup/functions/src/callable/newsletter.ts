import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { onCall, HttpsError } from '../util/sentry/https';
import { ratsFirestore } from '../api/firestore';
import { AccountRateLimit, enforceAccountRateLimit } from '../util/rateLimit';

/**
 * Server-only (no client rule matches it): one doc per subscriber, keyed by the
 * SHA-256 of the normalised email so the id holds no address.
 */
export const NEWSLETTER_COLLECTION = 'newsletter-subscribers';
export const NEWSLETTER_SOURCE = 'web-homepage';

const HOUR_MS = 60 * 60 * 1000;
export const NEWSLETTER_RATE_LIMITS: Record<'ip' | 'email', AccountRateLimit> = {
  ip: {
    bucket: 'newsletterIp',
    max: 10,
    windowMs: HOUR_MS,
    message: 'Too many signups from here.',
  },
  email: {
    bucket: 'newsletterEmail',
    max: 3,
    windowMs: HOUR_MS,
    message: 'Too many signups for this address.',
  },
};

const schema = z.object({ email: z.string().trim().toLowerCase().max(254).email() });

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

export const newsletterDocId = (email: string): string => sha256(email);

/**
 * The caller's IP as the request reached the function (rawRequest.ip), or one
 * shared bucket when absent. Never a client-sent X-Forwarded-For entry, which
 * the caller controls. Whether rawRequest.ip is the visitor's own address on
 * the deployed runtime is to be confirmed on staging (functions-xl.md); the
 * per-address limit holds either way.
 */
function callerIp(raw: { ip?: unknown } | undefined): string {
  return typeof raw?.ip === 'string' && raw.ip !== '' ? raw.ip : 'unknown';
}

// ─────────────────────────────────────────────────────────────────────────────
// subscribeToNewsletter (owner decision OD-11)
//
// The homepage form used to arrayUnion the address into subscriptions/emails,
// which the rules refuse. Public and unauthenticated (visitors aren't signed
// in), with no App Check or captcha on the web, so it is limited per IP and
// per address (util/rateLimit; the counter ids are hashes). Idempotent: a
// repeat signup changes nothing, and new and repeat answer alike, so the call
// doesn't reveal whether an address is subscribed. Logs carry no email or IP.
// ─────────────────────────────────────────────────────────────────────────────
export const subscribeToNewsletter = onCall(async (request) => {
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  }
  const { email } = parsed.data;

  // Hashed keys: util/rateLimit logs its key when a limit is hit, and an
  // address or IP must never reach the logs.
  await enforceAccountRateLimit(
    `ip:${sha256(callerIp(request.rawRequest))}`,
    NEWSLETTER_RATE_LIMITS.ip,
  );
  await enforceAccountRateLimit(`email:${newsletterDocId(email)}`, NEWSLETTER_RATE_LIMITS.email);

  const ref = ratsFirestore.collection(NEWSLETTER_COLLECTION).doc(newsletterDocId(email));
  const added = await ratsFirestore.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.create(ref, { email, source: NEWSLETTER_SOURCE, createdAt: FieldValue.serverTimestamp() });
    return true;
  });

  logger.info('subscribeToNewsletter: done', { added });
  return { ok: true as const };
});
