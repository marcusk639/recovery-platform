/**
 * Escalates stuck `charged` autopay attempts of guests the run does not
 * charge (item 6 follow-up, lead 2026-12-15).
 *
 * chargedAttempts.ts flags a stuck `charged` attempt (stale: Stripe is asked,
 * staleAttempts.ts; reconciled but unapplied past 3 days: rentNotApplied,
 * rentApplied.ts) only for the run's candidates, guests with autopay on and
 * rent owed. This runs the same checks for everyone else, so every stuck
 * charge reaches a human, and the manual-payment cap (rent/inFlightCap.ts)
 * releases one whose stale check found that no money moved. One whose money
 * moved or may have keeps counting until its payment is applied (round 4, B).
 * It decides no charge: its holds are discarded.
 *
 * Bounded reads: one single-field range query on `createdAt` (an ISO string,
 * automatically indexed, no composite index), filtered to `charged` in memory.
 * ESCALATION_WINDOW_MS covers the latest point either flag is due (10 days
 * stale; reconciliation a few days after the charge plus 3) with about two
 * weeks to spare for missed runs. An attempt still unchecked past it stays
 * counted by the cap (blocking, never widening) until a human acts.
 *
 * Candidates are skipped: chargedAttempts.ts already checks theirs, and a
 * second Stripe call per run is waste. Never throws; a failure is logged and
 * the run goes on, since this only escalates.
 */
import { logger } from 'firebase-functions';
import { rentCollectionAttemptCollection } from '../api/firestore';
import { STALE_IN_FLIGHT_MS } from './rentAttempts';
import { ReconciledAttempt, reconciledAttemptsHolding } from './rentApplied';
import { IntentLookup, staleAttemptHolds } from './staleAttempts';

export const ESCALATION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export async function escalateChargedAttempts(
  now: Date,
  lookup: IntentLookup,
  candidateIds: ReadonlySet<string>,
): Promise<void> {
  try {
    const since = new Date(now.getTime() - ESCALATION_WINDOW_MS).toISOString();
    const snapshot = await rentCollectionAttemptCollection.where('createdAt', '>=', since).get();
    const reconciled: ReconciledAttempt[] = [];
    const stale: ReconciledAttempt[] = [];
    for (const doc of snapshot.docs) {
      const data = doc.data() ?? {};
      if (data.status !== 'charged' || typeof data.guestId !== 'string') continue;
      if (candidateIds.has(data.guestId)) continue;
      const attempt = { id: doc.id, ref: doc.ref, data };
      if (data.reconciledAt != null) {
        reconciled.push(attempt);
        continue;
      }
      const createdAt = Date.parse(typeof data.createdAt === 'string' ? data.createdAt : '');
      if (now.getTime() - createdAt > STALE_IN_FLIGHT_MS) stale.push(attempt);
    }
    await reconciledAttemptsHolding(reconciled, now);
    await Promise.all(stale.map((attempt) => staleAttemptHolds(attempt, now, lookup)));
  } catch (err) {
    logger.error('chargedEscalation: could not escalate charged attempts; collection continues', {
      err: (err as Error)?.message,
    });
  }
}
