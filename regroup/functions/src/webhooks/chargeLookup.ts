/**
 * What the reversal steps share: the event's context, the charge lookup that
 * acknowledges only events that were never ours, and the transfer reads.
 * Split from transferReversals.ts so the refund and dispute paths
 * (disputeReversals.ts) can share it without importing each other.
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isResourceMissing } from '../util/stripe';

export function transferIdOf(charge: Stripe.Charge): string | null {
  const t = charge.transfer;
  return typeof t === 'string' ? t : (t?.id ?? null);
}

/** What the webhook knows about the event that triggered a reversal step. */
export interface EventContext {
  eventId: string;
  eventType: string;
  /** event.account: set when a connected-account event reached the platform handler. */
  account?: string | null;
  /** event.livemode, when Stripe sent it. Absent is treated as same-mode. */
  livemode?: boolean;
  /**
   * deployedStripeMode() === 'live': true unless the deployed key is a test key
   * (an unset or unrecognised key counts as live).
   */
  deployedLivemode: boolean;
  /** event.created (epoch seconds), when the webhook knows it. */
  eventCreated?: number;
}

/**
 * Retrieves the charge a refund or dispute event points at.
 *
 * resource_missing is acknowledged (null) only when the event was never ours to
 * act on: it carries a connected-account id, or it carries a livemode that
 * differs from the deployed mode. verifyStripeWebhook already rejects
 * other-mode events, so that second branch is defence in depth; don't relax
 * the verifier on the strength of it. Otherwise it is rethrown after an error log.
 * A signed, same-mode platform event whose charge the key cannot see means a
 * wrong key or account, and acknowledging would mark the event done and drop
 * the reversal for good; a 500 lets Stripe retry until that is fixed.
 *
 * Scoped to this one lookup on purpose: resource_missing from any later call (a
 * stale transfer, a deleted destination) also propagates.
 */
export async function retrieveChargeOrNull(
  stripe: Stripe,
  chargeId: string,
  ctx: EventContext,
): Promise<Stripe.Charge | null> {
  try {
    return await stripe.charges.retrieve(chargeId);
  } catch (err) {
    if (!isResourceMissing(err)) throw err;
    const otherMode = ctx.livemode !== undefined && ctx.livemode !== ctx.deployedLivemode;
    if (ctx.account || otherMode) {
      // warn, not info: this skips a reversal on a money path.
      logger.warn('transferReversals: charge not found in Stripe, event not ours; ignoring', {
        eventId: ctx.eventId,
        eventType: ctx.eventType,
        chargeId,
        account: ctx.account ?? null,
        reason: ctx.account ? 'connected-account' : 'other-mode',
      });
      return null;
    }
    logger.error('transferReversals: charge not found for a same-mode platform event', {
      eventId: ctx.eventId,
      eventType: ctx.eventType,
      chargeId,
    });
    throw err;
  }
}

/** Reversible amount left on the transfer, so a reversal can't overshoot. */
export async function remainingOnTransfer(
  stripe: Stripe,
  transferId: string,
): Promise<Stripe.Transfer> {
  return stripe.transfers.retrieve(transferId);
}
