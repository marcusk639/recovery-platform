/**
 * scheduledRentCollection
 *
 * Daily auto-pay rent collection. Runs at 10 AM UTC. Queries guests with
 * autoPayEnabled === true and rentOwed > 0, then attempts a Stripe
 * PaymentIntent for each. Uses Promise.allSettled so one failure does not stop
 * the rest.
 *
 * Repeat-charge protection lives in `rentAttempts.ts` and is keyed on IN-FLIGHT
 * AMOUNT, not on a calendar period or the Stripe idempotency key — read that
 * file's header before changing anything here. The per-day key only collapses
 * retries of a single invocation. The ledger (`rentOwed`, the `payments`
 * document) is written by the webhook, not here, which is exactly why in-flight
 * charges have to be tracked separately from the balance.
 *
 * Whose card: this charges whatever stripeCustomerId / defaultPaymentMethodId
 * the guest doc carries, into that guest's house, so those two fields are
 * server-only in firestore.rules (no client, admins included, may set or
 * change them). updatePaymentInfo, their only writer, lets only the resident
 * set defaultPaymentMethodId on their own guest doc. Nothing writes
 * stripeCustomerId on a guest doc today, so this job charges no one. Whoever
 * builds autopay must create the resident's Stripe customer with
 * metadata.userId, and before charging check that it equals guest.userId and
 * that the payment method's customer equals guest.stripeCustomerId.
 *
 * Firestore note: equality on one field (autoPayEnabled) combined with a range
 * on another (rentOwed) is permitted, but that pair still needs a composite
 * index — see regroup/mobile/firebase/firestore.indexes.json. Range
 * inequalities on two different fields are not allowed.
 */

import { onSchedule } from '../util/sentry/scheduler';
import { logger } from 'firebase-functions';
import Stripe from 'stripe';
import { guestCollection } from '../api/firestore';
import { STRIPE_SECRET_KEY } from '../config';
import { computeRentFee, RentPaymentMethodType } from '../util/rentFee';
import { STRIPE_API_VERSION } from '../util/stripeApiVersion';
import { Cents } from '../util/money';
import {
  loadInFlightCentsByGuest,
  reportAttemptsNeedingReconciliation,
  reportPaymentsNeedingReconciliation,
  markRentAttemptCharged,
  markRentAttemptFailed,
  recordRentAttempt,
} from './rentAttempts';
import { loadUnreconciledChargedCents } from './chargedAttempts';
import { escalateChargedAttempts } from './chargedEscalation';
import { markRentAttemptSkipped, residentPaymentStartedSince } from './residentPaymentRace';
import { stripeIntentLookup } from './staleAttempts';
import { dueAfterHolds } from './dueAfterHolds';
import {
  cancelBeforeCharge,
  loadResidentPaymentHolds,
  stripeResidentLookup,
} from './residentPaymentHolds';
import { createRentDestinationLookup } from './rentDestination';

interface AutoPayGuest {
  id: string;
  houseId: string;
  stripeCustomerId: string;
  defaultPaymentMethodId: string;
  rentOwed: Cents;
  /** The resident's Firebase uid; absent on an intake doc with no account. */
  userId?: string;
}

export interface RentCollectionSummary {
  /** Guests the selection query matched, before the in-flight subtraction. */
  matchedCount: number;
  /** Guests a charge was actually attempted for. */
  attemptedCount: number;
  /** Attempts that threw. */
  failureCount: number;
  /**
   * Guests not charged because their house can't receive rent: no house, no
   * connected Stripe account, or an account that isn't `active`. Their balance
   * stays owed and the next run charges it once the house is ready.
   */
  notChargedHouseNotReadyCount: number;
  /**
   * Attempts whose Stripe outcome is unknown and awaiting a human. `null` means
   * the sweep itself failed and the count is unknown; 0 means none were found.
   */
  needsReconciliationCount: number | null;
  /**
   * Payments the webhook quarantined and no operator has resolved yet. `null`
   * means the sweep itself failed; 0 means none were found.
   */
  paymentsNeedingReconciliationCount: number | null;
}

/** Runs a reporting sweep; returns null, never throws, when the sweep fails. */
async function runReportSweep(
  sweep: 'attempts' | 'payments',
  report: () => Promise<number>,
): Promise<number | null> {
  try {
    return await report();
  } catch (err) {
    // `code` is the field that says whether this is worth paging for: a
    // Firestore UNAVAILABLE is transient and self-clearing, while
    // PERMISSION_DENIED or FAILED_PRECONDITION (a missing index) will repeat
    // every day until someone acts. The message alone does not distinguish them.
    const e = err as { message?: string; code?: unknown; stack?: string } | null;
    logger.error(
      'scheduledRentCollection: reconciliation sweep failed, count unknown; collection continues',
      {
        sweep,
        code: e?.code ?? null,
        reason: e?.message ?? String(err),
        stack: e?.stack ?? null,
      },
    );
    return null;
  }
}

/**
 * Exported for unit testing. Performs the auto-pay collection pass.
 */
export async function runRentCollection(): Promise<RentCollectionSummary> {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
    apiVersion: STRIPE_API_VERSION,
  });

  const now = new Date();
  const lookup = stripeIntentLookup(stripe);
  const autoPayGuestsOwing = () =>
    guestCollection.where('autoPayEnabled', '==', true).where('rentOwed', '>', 0).get();

  // Order matters. Scan in-flight first so a stale attempt is FLAGGED (and
  // asked about at Stripe) before the sweep, so it is reported today rather
  // than a run later. Both run BEFORE the guest query, because the early
  // returns below would otherwise skip them on a day with nothing to charge.
  const { byGuest: inFlightByGuest } = await loadInFlightCentsByGuest(now, lookup);
  // Residents' own payments in flight (createPaymentIntent): held on what
  // Stripe says now. Read before the balances, like every hold.
  const residentLookup = stripeResidentLookup(stripe);
  const residentHolds = await loadResidentPaymentHolds(now, residentLookup);
  // The sweeps are diagnostic. A failure must not stop the day's collection, so
  // it is logged loudly and surfaced as a null count instead of thrown.
  const needsReconciliationCount = await runReportSweep(
    'attempts',
    reportAttemptsNeedingReconciliation,
  );
  const paymentsNeedingReconciliationCount = await runReportSweep(
    'payments',
    reportPaymentsNeedingReconciliation,
  );

  // Selects the candidates only; their balances are read again below.
  const snapshot = await autoPayGuestsOwing();
  // Stuck `charged` attempts of everyone else are checked and flagged too
  // (chargedEscalation.ts). Charges nothing. It runs
  // last, on every way out, so it never sits between the holds and a charge;
  // its new flags reach the sweep above on the next run.
  const candidates = new Set(snapshot.docs.map((doc) => doc.id));
  const escalate = () => escalateChargedAttempts(now, lookup, candidates);

  if (snapshot.empty) {
    logger.info('scheduledRentCollection: no auto-pay guests with rent owed');
    await escalate();
    return {
      matchedCount: 0,
      attemptedCount: 0,
      failureCount: 0,
      notChargedHouseNotReadyCount: 0,
      needsReconciliationCount,
      paymentsNeedingReconciliationCount,
    };
  }

  const today = now.toISOString().split('T')[0];

  // Unreconciled `charged` attempts hold their amount until the webhook lands,
  // read per matched guest (chargedAttempts.ts): never released by age alone.
  const candidateIds = snapshot.docs.map((doc) => doc.id);
  const chargedByGuest = await loadUnreconciledChargedCents(candidateIds, now, lookup);

  // Every hold is decided; only now read the balances they are subtracted
  // from (dueAfterHolds.ts explains why this order can't double-charge).
  const fresh = await autoPayGuestsOwing();
  const due = dueAfterHolds(fresh.docs, new Set(candidateIds), [inFlightByGuest, chargedByGuest, residentHolds.byGuest]);

  if (due.length === 0) {
    logger.info('scheduledRentCollection: nothing due beyond in-flight charges', {
      matchedCount: snapshot.size,
    });
    await escalate();
    return {
      matchedCount: snapshot.size,
      attemptedCount: 0,
      failureCount: 0,
      notChargedHouseNotReadyCount: 0,
      needsReconciliationCount,
      paymentsNeedingReconciliationCount,
    };
  }

  const destinationFor = createRentDestinationLookup();
  let notChargedHouseNotReadyCount = 0;

  const results = await Promise.allSettled(
    due.map(async ({ doc, dueCents }) => {
      const guest: AutoPayGuest = {
        id: doc.id,
        ...doc.data(),
      } as AutoPayGuest;

      if (!guest.defaultPaymentMethodId || !guest.stripeCustomerId) {
        logger.warn('scheduledRentCollection: guest missing payment info', {
          guestId: guest.id,
        });
        return;
      }

      // rentOwed is stored as integer cents, but the Firestore doc is read with
      // an unchecked cast. Guard against legacy/float/non-numeric values —
      // Stripe rejects a non-integer or non-positive `amount`, which would
      // otherwise reject inside this promise and be swallowed by the aggregate
      // failure handler below (a silently uncollected rent). Log + skip.
      if (!Number.isFinite(guest.rentOwed) || guest.rentOwed <= 0) {
        logger.error('scheduledRentCollection: invalid rentOwed, skipping', {
          guestId: guest.id,
        });
        return;
      }
      // Rent goes to the house's Connect account. Without one that can
      // receive it, don't charge: a charge with no destination keeps the
      // resident's rent in the platform balance. Checked before the attempt
      // is recorded, so a skipped guest leaves nothing in flight.
      const destination = await destinationFor(guest.houseId);
      if (!destination) {
        notChargedHouseNotReadyCount += 1;
        logger.warn('scheduledRentCollection: house cannot receive rent yet, not charging', {
          guestId: guest.id,
          houseId: guest.houseId,
        });
        return;
      }

      // A payment sheet the resident left open could still be paid after this
      // charge: cancel it first, and skip them if that fails (residentPaymentHolds.ts).
      if (!(await cancelBeforeCharge(guest.id, residentHolds, residentLookup))) return;

      // Charge what is actually outstanding, not the gross balance: part of it
      // may already be in flight.
      const amountCents = dueCents;
      const idempotencyKey = `auto-rent-${guest.id}-${today}`;

      // Record BEFORE touching Stripe. If this write fails no charge happens,
      // and if the charge succeeds while a follow-up write fails the record is
      // already durable and its amount still counts as in-flight.
      const attemptRef = await recordRentAttempt({
        guestId: guest.id,
        houseId: guest.houseId,
        amountCents,
        nowIso: now.toISOString(),
        stripeCustomerId: guest.stripeCustomerId,
      });

      // Then re-read the resident's own payments: one started since the holds
      // were read wrote its record before reading this attempt, so one of the
      // two always sees the other (residentPaymentRace.ts). Never charge over it.
      if (await residentPaymentStartedSince(guest.id, residentHolds.seen)) {
        await markRentAttemptSkipped(attemptRef, { guestId: guest.id });
        return;
      }

      // Method-aware platform fee (P-1/P-2): look up the stored default
      // method's type so ACH vs card is priced correctly; legacy houses stay on
      // the flat 2% via the allow-list (P-3). The method type only affects the
      // (cents-level) fee, so if the lookup fails (deleted method, rate limit,
      // transient network) price it as a card rather than skip the rent.
      let paymentMethodType: RentPaymentMethodType = 'card';
      try {
        const method = await stripe.paymentMethods.retrieve(guest.defaultPaymentMethodId);
        paymentMethodType = method.type === 'us_bank_account' ? 'us_bank_account' : 'card';
      } catch (err) {
        logger.warn(
          'scheduledRentCollection: payment method lookup failed, ' + 'defaulting to card fee',
          { guestId: guest.id, err: (err as Error)?.message },
        );
      }

      const fee = computeRentFee({ amountCents, paymentMethodType });
      let intent: Stripe.PaymentIntent;
      try {
        intent = await stripe.paymentIntents.create(
          {
            amount: amountCents,
            currency: 'usd',
            customer: guest.stripeCustomerId,
            payment_method: guest.defaultPaymentMethodId,
            confirm: true,
            off_session: true,
            metadata: {
              guestId: guest.id,
              houseId: guest.houseId,
              // Lets the webhook reconcile the record this run created rather
              // than having to author one.
              rentAttemptId: attemptRef.id,
              // Copied onto payments/{id} by the webhook; the resident's
              // history query and the payments read rule key on it.
              ...(guest.userId ? { guestUserId: guest.userId } : {}),
              // The margin inside the fee: a refund or lost dispute gives the
              // house back only this part (webhooks/houseShare.ts).
              platformMarginCents: String(fee.marginCents),
            },
            transfer_data: { destination: destination.accountId },
            application_fee_amount: fee.totalCents,
          },
          { idempotencyKey },
        );
      } catch (err) {
        await markRentAttemptFailed(attemptRef, err, { guestId: guest.id });
        throw err;
      }

      await markRentAttemptCharged(attemptRef, intent, { guestId: guest.id });

      logger.info('scheduledRentCollection: payment created', {
        guestId: guest.id,
        intentId: intent.id,
        status: intent.status,
      });
    }),
  );

  // Surface each failed charge with its guest id and sanitized reason so a
  // declined/errored auto-pay can be followed up — an aggregate count alone
  // hides which resident's rent went uncollected and why.
  let failureCount = 0;
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      failureCount += 1;
      logger.error('scheduledRentCollection: charge failed', {
        guestId: due[index].doc.id,
        reason: (result.reason as Error)?.message ?? String(result.reason),
      });
    }
  });
  if (failureCount > 0) {
    logger.error('scheduledRentCollection: some payments failed', {
      failureCount,
      attemptedCount: due.length,
      matchedCount: snapshot.size,
    });
  }

  if (notChargedHouseNotReadyCount > 0) {
    // Not a job failure — an operator who hasn't finished Stripe onboarding is
    // a normal state — but rent that autopay can't collect should be visible.
    logger.warn('scheduledRentCollection: guests not charged, house cannot receive rent', {
      notChargedHouseNotReadyCount,
    });
  }

  await escalate();
  return {
    matchedCount: snapshot.size,
    attemptedCount: due.length,
    failureCount,
    notChargedHouseNotReadyCount,
    needsReconciliationCount,
    paymentsNeedingReconciliationCount,
  };
}

export const scheduledRentCollection = onSchedule(
  {
    schedule: '0 10 * * *',
    timeZone: 'UTC',
    secrets: [STRIPE_SECRET_KEY],
  },
  async (_event) => {
    logger.info('scheduledRentCollection: starting daily run');
    const summary = await runRentCollection();

    // Rethrow so Cloud Scheduler records a FAILURE. Logging alone left the job
    // reporting SUCCESS while every single charge failed, which is the state
    // that let this go unnoticed.
    if (summary.failureCount > 0) {
      throw new Error(
        `scheduledRentCollection: ${summary.failureCount} of ` +
          `${summary.attemptedCount} auto-pay charges failed`,
      );
    }
  },
);
