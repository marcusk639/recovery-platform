/**
 * Card autopay charges that Stripe reported `succeeded` at once but the
 * payment_intent.succeeded webhook has not reconciled yet.
 *
 * The job records such an attempt `charged`, but `rentOwed` drops only when
 * the webhook applies the payment (and stamps the attempt's `reconciledAt`).
 * Until then the charge holds its amount, or the next run (a new day's
 * idempotency key) would charge the same balance again.
 *
 * Owner decision: never charge again while an unreconciled `charged` attempt
 * exists. It is never released by age alone: once stale, Stripe is asked
 * (staleAttempts.ts). The scheduler never adjusts `rentOwed`: the webhook
 * owns that.
 *
 * Read per guest (`guestId ==`, a single-field query Firestore indexes
 * automatically), filtered in memory, so the block does not lapse with any
 * time window and needs no composite index.
 */
import { rentCollectionAttemptCollection } from '../api/firestore';
import { RentAttemptRef, STALE_IN_FLIGHT_MS } from './rentAttempts';
import { ReconciledAttempt, reconciledAttemptsHolding } from './rentApplied';
import { IntentLookup, staleAttemptHolds } from './staleAttempts';

interface ChargedDoc {
  id: string;
  ref: RentAttemptRef;
  data: () => Record<string, unknown> | undefined;
}

/**
 * Cents held per guest by unreconciled `charged` attempts, for the given
 * guests. A malformed amount blocks the guest entirely (unknown is not zero).
 */
export async function loadUnreconciledChargedCents(
  guestIds: readonly string[],
  now: Date,
  lookup: IntentLookup,
): Promise<Map<string, number>> {
  const byGuest = new Map<string, number>();
  await Promise.all(
    guestIds.map(async (guestId) => {
      const snapshot = await rentCollectionAttemptCollection.where('guestId', '==', guestId).get();
      const reconciled: ReconciledAttempt[] = [];
      for (const doc of snapshot.docs as ChargedDoc[]) {
        const data = doc.data() ?? {};
        if (data.status !== 'charged') continue;
        if (data.reconciledAt != null) {
          reconciled.push({ id: doc.id, ref: doc.ref, data });
          continue;
        }
        const createdAt = Date.parse(typeof data.createdAt === 'string' ? data.createdAt : '');
        const fresh = Number.isFinite(createdAt) && now.getTime() - createdAt <= STALE_IN_FLIGHT_MS;
        if (!fresh && !(await staleAttemptHolds({ id: doc.id, ref: doc.ref, data }, now, lookup))) continue;
        const amount = Number.isFinite(data.amountCents) ? (data.amountCents as number) : Infinity;
        byGuest.set(guestId, (byGuest.get(guestId) ?? 0) + amount);
      }
      // Reconciled, but held until the payment has rentApplied (rentApplied.ts).
      const held = await reconciledAttemptsHolding(reconciled, now);
      for (const { id, data } of reconciled) {
        if (!held.has(id)) continue;
        const amount = Number.isFinite(data.amountCents) ? (data.amountCents as number) : Infinity;
        byGuest.set(guestId, (byGuest.get(guestId) ?? 0) + amount);
      }
    }),
  );
  return byGuest;
}
