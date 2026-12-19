import * as admin from "firebase-admin";
import Stripe from "stripe";
import {
  createStripeClient,
  isAccountInvalid,
  isResourceMissing,
} from "../util/stripe";
import {
  fetchConnectAccountStatus,
  houseAccountApi,
  type ConnectAccountStatus,
} from "../util/connectAccountStatus";

// Lazily instantiated to avoid constructing the Stripe client at module load
// (Firebase source analysis loads modules without secrets bound, so eager
// `createStripeClient()` would throw on an empty key). Memoized on first use.
let _stripe: Stripe | undefined;
const getStripe = (): Stripe => (_stripe ??= createStripeClient());
import { onRequest } from "../util/sentry/https";
import { reportError } from "../util/sentry/reporting";
import { rentAppliedFields, rentDecrementCents, restoreRefundedRent } from "./refundRestore";
import { logger } from "firebase-functions";
import {
  SENDGRID_API_KEY,
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
  STRIPE_CONNECT_WEBHOOK_SECRET,
  STRIPE_TEST_WEBHOOK_SECRET,
  STRIPE_CONNECT_TEST_WEBHOOK_SECRET,
} from "../config";
import {
  deployedStripeMode,
  webhookSecretCandidates,
  type WebhookSecretCandidate,
} from "../util/stripeWebhookSecrets";
import { verifyStripeWebhook } from "../util/verifyStripeWebhook";
import { type EventContext, reverseTransfersForRefunds } from "./transferReversals";
import { handleRefundFailed } from "./refundFailure";
import { owedLedgerIn, refundDidFail } from "./refundPayback";
import { refundEventSupersededFor } from "./refundFailureRent";
import { handlePaymentDisputeEvent } from "./paymentDisputeEvents";
import { sendFcmToHouseAdmins } from "../util/notifications";
import { pushData, SUBSCRIPTION_PUSH_TARGET, type PushTarget } from "../util/pushTarget";
import { sendFailure } from "../util/fcmLog";
import { pushMessage } from "../util/pushMessage";
import { syncOperatorTier } from "./syncOperatorTier";
import { syncOperatorStatus } from "./subscriptionState";
import {
  isLaunchCancellation,
  PAYMENT_ACTION_NOTICE,
  trialEndingNotice,
} from "./subscriptionNotices";
import { operatorStatusToHouseStatus } from "../util/entitlement";
import { graceDeadline, invoiceFinalizedAt } from "../util/grace";
import { periodEndSeconds } from "../util/subscriptionPeriod";
import { sendEmail, regroupEmail } from "../util/email";
import type { SubscriptionDoc } from "../api/firestore";
import { Cents } from "../util/money";

// ---------------------------------------------------------------------------
// Firestore data-model types
// ---------------------------------------------------------------------------

interface HouseDoc {
  stripeAccountId: string;
  /** Which Accounts API created the account; absent on pre-field (v1) houses. */
  stripeAccountApi?: "v1" | "v2";
  stripeStatus:
    | "active"
    | "pending"
    | "restricted"
    | "disconnected"
    | "not_connected";
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeRequirements?: string[];
}

interface GuestDoc {
  houseId: string;
  userId: string;
  firstName: string;
  lastName: string;
  rentOwed?: Cents;
  rentDueDate?: string; // YYYY-MM-DD (optional live field)
  email?: string;
}

// SubscriptionDoc is the shared shape of a `subscriptions` collection doc,
// defined in ../api/firestore (and seeded there by createOperatorSubscription).

interface UserDoc {
  // Canonical per-user FCM token field (see entities/User.ts and util/notifications.ts).
  messagingToken?: string[];
}

// ---------------------------------------------------------------------------
// Helper — extract subscription ID from invoice (API 2026-01-28.clover)
//
// In the 2026-01-28.clover API version, Invoice.subscription was removed.
// The subscription reference is now nested under invoice.parent.subscription_details.
// ---------------------------------------------------------------------------

function getSubscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const parent = invoice.parent;
  if (!parent) return null;
  if (parent.type !== "subscription_details") return null;
  const subDetails = parent.subscription_details;
  if (!subDetails) return null;
  const sub = subDetails.subscription;
  if (!sub) return null;
  return typeof sub === "string" ? sub : sub.id;
}

// ---------------------------------------------------------------------------
// Helper — send FCM notification to a single Firebase user
// ---------------------------------------------------------------------------

async function sendFcmToUser(
  userId: string,
  title: string,
  body: string,
  target?: PushTarget,
): Promise<void> {
  try {
    const db = admin.firestore();
    const userSnap = await db.collection("users").doc(userId).get();
    if (!userSnap.exists) return;

    const userData = userSnap.data() as UserDoc;
    const tokens: string[] = userData.messagingToken ?? [];
    if (tokens.length === 0) return;

    const messaging = admin.messaging();
    const sendPromises = tokens.map((token) =>
      messaging
        .send({
          token,
          // notifee payload and channel too, or Android shows nothing with the
          // app open (util/pushMessage.ts).
          ...pushMessage({ title, body, ...(target ? { data: pushData(target) } : {}) }),
        })
        .catch((err: Error) => {
          logger.warn("sendFcmToUser: send failed (non-fatal)", sendFailure(token, err));
        }),
    );
    await Promise.all(sendPromises);
  } catch (err) {
    // Notification failures must never surface as fatal errors
    logger.warn("sendFcmToUser error (non-fatal)", {
      userId,
      err: (err as Error).message,
    });
  }
}

// ---------------------------------------------------------------------------
// Helper — find a house document by stripeAccountId (used for Connect events)
// ---------------------------------------------------------------------------

// Throws on a read error. A handler whose only effect is a one-off alert uses
// this directly, so a transient failure releases the event for Stripe's retry
// instead of reading as "no house".
async function lookupHouseByStripeAccountId(
  accountId: string,
): Promise<{ id: string; data: HouseDoc } | null> {
  const db = admin.firestore();
  const snap = await db
    .collection("houses")
    .where("stripeAccountId", "==", accountId)
    .limit(1)
    .get();

  if (snap.empty) return null;

  const doc = snap.docs[0];
  return { id: doc.id, data: doc.data() as HouseDoc };
}

async function findHouseByStripeAccountId(
  accountId: string,
): Promise<{ id: string; data: HouseDoc } | null> {
  try {
    return await lookupHouseByStripeAccountId(accountId);
  } catch (err) {
    logger.error("findHouseByStripeAccountId error", {
      accountId,
      err: (err as Error).message,
    });
    return null;
  }
}

// ---------------------------------------------------------------------------
// Helper — resolve the operator UID from a Stripe Subscription object.
//
// Strategy (B10/W12):
//   1. Read userId from Stripe subscription metadata (set at creation time).
//   2. If missing, fall back to a Firestore query on the subscriptions collection.
// ---------------------------------------------------------------------------

async function resolveOperatorUid(
  subscription: Stripe.Subscription,
): Promise<string | null> {
  // Fast path: userId stored in Stripe metadata by createOperatorSubscription (W12)
  const uidFromMeta = subscription.metadata?.userId;
  if (uidFromMeta) return uidFromMeta;

  // Slow path: query subscriptions collection by stripeSubscriptionId
  try {
    const db = admin.firestore();
    const snap = await db
      .collection("subscriptions")
      .where("stripeSubscriptionId", "==", subscription.id)
      .limit(1)
      .get();
    if (!snap.empty) {
      const doc = snap.docs[0].data() as SubscriptionDoc;
      if (doc.userId) return doc.userId;
    }
  } catch (err) {
    logger.warn("resolveOperatorUid: subscriptions query failed", {
      subscriptionId: subscription.id,
      err: (err as Error).message,
    });
  }

  // Last resort: query users collection by subscriptionId
  try {
    const db = admin.firestore();
    const snap = await db
      .collection("users")
      .where("subscriptionMetadata.subscriptionId", "==", subscription.id)
      .limit(1)
      .get();
    if (!snap.empty) {
      return snap.docs[0].id;
    }
  } catch (err) {
    logger.warn("resolveOperatorUid: users query failed", {
      subscriptionId: subscription.id,
      err: (err as Error).message,
    });
  }

  logger.warn("resolveOperatorUid: could not resolve operator uid", {
    subscriptionId: subscription.id,
  });
  return null;
}

// ---------------------------------------------------------------------------
// Helper — update subscriptionStatus (and optionally guestGraceEndsAt) on
// all house documents owned by the given operator.
//
// B10: Guests read house.subscriptionStatus and house.guestGraceEndsAt to
// determine access, so every subscription webhook must propagate to houses.
// ---------------------------------------------------------------------------

type HouseSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "unpaid";

/**
 * Grace for the houses being written: start (or keep) a deadline from a failed
 * invoice's finalized_at, or clear it once Stripe says the subscription is live.
 */
type GraceUpdate = { finalizedAt: number } | "clear";

async function updateHouseSubscriptionStatus(
  operatorUid: string,
  subscriptionId: string,
  status: HouseSubscriptionStatus,
  grace?: GraceUpdate,
): Promise<void> {
  const db = admin.firestore();

  // An older subscription (one replaced at re-subscribe, or an orphan from a
  // retried checkout) must not set the status of the houses the current one pays for.
  const operatorSnap = await db.collection("users").doc(operatorUid).get();
  const currentId = operatorSnap.exists
    ? operatorSnap.data()?.subscriptionMetadata?.subscriptionId
    : undefined;
  if (typeof currentId === "string" && currentId !== "" && currentId !== subscriptionId) {
    logger.warn("updateHouseSubscriptionStatus: not the operator's current subscription; houses unchanged", {
      operatorUid,
      subscriptionId,
      status,
    });
    return;
  }

  // createHouses stores the operator's uid in ownerId; its adminIds hold an
  // admin-record id, not the uid. Older houses have the uid in adminIds or
  // adminId instead, so those lookups stay.
  const houses = db.collection("houses");
  const snaps = await Promise.all([
    houses.where("ownerId", "==", operatorUid).get(),
    houses.where("adminIds", "array-contains", operatorUid).get(),
    houses.where("adminId", "==", operatorUid).get(),
  ]);

  const docMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  snaps.forEach((snap) => snap.docs.forEach((d) => docMap.set(d.id, d)));

  if (docMap.size === 0) {
    logger.warn("updateHouseSubscriptionStatus: no houses found for operator", {
      operatorUid,
      status,
    });
    return;
  }

  const batch = db.batch();

  for (const doc of docMap.values()) {
    const update: Record<string, unknown> = {
      subscriptionStatus: status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (grace === "clear") {
      update.guestGraceEndsAt = admin.firestore.FieldValue.delete();
    } else if (grace) {
      update.guestGraceEndsAt = graceDeadline(doc.data()?.guestGraceEndsAt, grace.finalizedAt);
    }
    batch.update(
      doc.ref,
      update as FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>,
    );
  }

  await batch.commit();

  logger.info("updateHouseSubscriptionStatus: updated houses", {
    operatorUid,
    status,
    houseCount: docMap.size,
    grace: grace ?? "(no change)",
  });
}

// ---------------------------------------------------------------------------
// Helper — upsert the payments document for a given PaymentIntent
// ---------------------------------------------------------------------------

async function upsertPaymentDoc(
  paymentIntentId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const ref = admin.firestore().collection("payments").doc(paymentIntentId);
  let toWrite = fields;
  if ("createdAt" in fields) {
    // createdAt is write-once: a redelivered event must not re-date the original
    // payment (history ordering and the analytics date window key on it). A doc
    // that exists without createdAt (a refund event landed first) still gets it.
    const existing = await ref.get();
    if (existing.exists && existing.data()?.createdAt != null) {
      const { createdAt: _keep, ...rest } = fields;
      toWrite = rest;
    }
  }
  await ref.set(toWrite, { merge: true });
}

/**
 * `{ guestUserId }` to spread into a payments write, or `{}` when there is no
 * uid. The payments read rule admits a resident only when
 * resource.data.guestUserId is their uid, and their history query filters on
 * it, so without this a resident can never see their own payment. The key is
 * omitted rather than written as undefined, which Firestore rejects.
 */
function guestUserIdField(uid: unknown): { guestUserId?: string } {
  return typeof uid === "string" && uid.length > 0 ? { guestUserId: uid } : {};
}

/**
 * Backfill guestUserId from the guest doc for a PaymentIntent created before
 * createPaymentIntent / scheduledRentCollection put it in metadata. Uses a
 * guest snapshot the caller already read, so it adds no read, and it runs only
 * after the payment record is written: a failure here (500, Stripe retries)
 * never leaves a captured payment unrecorded, and the write is idempotent.
 */
async function backfillGuestUserIdFromGuest(
  paymentIntent: Stripe.PaymentIntent,
  guestData: GuestDoc,
): Promise<void> {
  if (guestUserIdField(paymentIntent.metadata?.guestUserId).guestUserId) {
    return; // Already written from metadata.
  }
  const field = guestUserIdField(guestData.userId);
  if (field.guestUserId) {
    await upsertPaymentDoc(paymentIntent.id, field);
  }
}

// ---------------------------------------------------------------------------
// Event handler: payment_intent.succeeded
// ---------------------------------------------------------------------------

async function handlePaymentIntentSucceeded(
  paymentIntent: Stripe.PaymentIntent,
): Promise<void> {
  const { guestId, houseId } = paymentIntent.metadata ?? {};

  if (!guestId || !houseId) {
    logger.warn("payment_intent.succeeded: missing metadata", {
      paymentIntentId: paymentIntent.id,
      metadata: paymentIntent.metadata,
    });
    // Still write a partial payment doc so ops can investigate
    await upsertPaymentDoc(paymentIntent.id, {
      stripePaymentIntentId: paymentIntent.id,
      // Integer cents, matching every other writer and reader of this field
      // (#82). Guarded by the USD check below on the metadata-bearing path;
      // here the currency is recorded alongside so a non-USD stray is
      // identifiable rather than silently summed.
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
      status: "succeeded",
      houseId: houseId ?? null,
      guestId: guestId ?? null,
      ...guestUserIdField(paymentIntent.metadata?.guestUserId),
      // Without createdAt this document falls out of every query: getPaymentHistory
      // orders by it (mobile/src/services/payments.ts:191) and analytics filters
      // on inWindow(toDateStr(createdAt)) (callable/analytics.ts:168), and both
      // exclude a document missing the field. The consequence differs by which
      // key is absent: with a houseId the payment counts toward that house's
      // collected revenue, unattributed to any resident, and trips the
      // duePaymentCount < paymentCount caveat; with a guestId it restores the
      // payment to that resident's history. Collected revenue is a house-level
      // total and the house did receive the money, so counting it is correct.
      // The on-time rate excludes it by design, for want of a dueDate
      // (analytics.ts:187-191).
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return;
  }

  const db = admin.firestore();

  // Stripe amounts are in the currency's smallest unit, NOT always cents: JPY is
  // zero-decimal, so `amount: 50000` is ¥50,000 (about $335), not $500. rentOwed
  // is USD cents and is decremented by this figure with no conversion, so a
  // non-USD payment would clear a far larger balance than it paid. Refuse rather
  // than guess a rate.
  if (paymentIntent.currency !== "usd") {
    logger.error("stripeWebhook: refusing a non-USD payment on the rent ledger", {
      paymentIntentId: paymentIntent.id,
      currency: paymentIntent.currency,
    });
    // The funds are already captured — payment_intent.succeeded fires post-capture.
    // The throw below is permanent, so the event is marked done and Stripe never
    // redelivers: if we do not record the payment here, nothing anywhere records
    // it. Refusing to APPLY the payment and refusing to RECORD it are separate
    // decisions and only the first one is correct.
    //
    // This block must stay terminal. `reconciledAt: null` below is what makes the
    // record visible to the daily sweep, but it also overwrites an operator's
    // resolution timestamp. That is safe only because nothing re-enters here: the
    // PermanentWebhookError is caught in the dispatcher, which falls through to
    // markEventDone, and later deliveries short-circuit in claimEvent. If this
    // path is ever made to retry, make `reconciledAt` conditional first.
    await upsertPaymentDoc(paymentIntent.id, {
      stripePaymentIntentId: paymentIntent.id,
      // Deliberately not `amount`. That field is USD cents by contract (#82)
      // and this payment is not USD, so its minor units are not USD cents and
      // no conversion is available here. Writing them under `amount` would
      // credit the rent ledger a figure it cannot interpret. `amountMinorUnits`
      // carries the raw value next to `currency`, which is unambiguous.
      amountMinorUnits: paymentIntent.amount,
      currency: paymentIntent.currency,
      status: "succeeded",
      houseId,
      guestId,
      // Metadata only: this terminal path makes no guest read. A PaymentIntent
      // from before metadata carried it is left to backfillPaymentGuestUserId.
      ...guestUserIdField(paymentIntent.metadata?.guestUserId),
      rentApplied: false,
      needsManualReconciliation: true,
      refusedReason: "unsupported_currency",
      // Null, not absent: the reconciliation sweep queries reconciledAt == null,
      // which only matches a field that exists. An operator resolves the
      // record by setting this to a timestamp.
      reconciledAt: null,
      // Without createdAt this doc is invisible: analytics filters on
      // inWindow(toDateStr(createdAt)) which is false for undefined, and
      // getPaymentHistory orders by createdAt, which Firestore uses to
      // exclude documents missing the field. A quarantine record nobody can
      // query is not a quarantine record.
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    throw new PermanentWebhookError(
      `Unsupported currency ${paymentIntent.currency} on the rent ledger`,
    );
  }

  // amountCents is the ledger value: it is what `amount` stores, what rentOwed
  // is decremented by, and what analytics sums. amountDollars exists only for
  // human-facing notification copy below.
  const amountCents = paymentIntent.amount;
  const amountDollars = amountCents / 100;

  // 1. Write the payment record FIRST, before anything that can fail.
  // Refusing to apply a payment and refusing to record it are separate
  // decisions — the same principle the currency guard above applies. The guest
  // read below propagates on failure (500, claim released, Stripe retries),
  // and across a long outage that window is time the resident's history shows
  // nothing for a captured card. dueDate is not known yet; it rides on the
  // transaction's existing txn.set below, costing no extra write.
  await upsertPaymentDoc(paymentIntent.id, {
    stripePaymentIntentId: paymentIntent.id,
    houseId,
    guestId,
    // From metadata only, so this write still needs nothing that can fail. A
    // PaymentIntent created before metadata carried it is backfilled from the
    // guest read below.
    ...guestUserIdField(paymentIntent.metadata?.guestUserId),
    amount: amountCents,
    currency: paymentIntent.currency,
    status: "succeeded",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Read the guest once up front so we can both (a) capture the due date active
  // when this payment posted and (b) reuse the snapshot for the rentOwed
  // decrement + notifications below. (#34 on-time rate)
  const guestRef = db.collection("guests").doc(guestId);
  // Let a read failure propagate. It is transient, so isPermanent() is false and
  // the caller returns 500 and releases the claim for Stripe to retry. Swallowing
  // it left guestSnap undefined, which skipped the rentOwed decrement below while
  // the handler still returned successfully — so the event was marked done, Stripe
  // was told 200, and the charge was lost with only a warn to find it by.
  // Retrying is safe: rentApplied lives on paymentRef, which is in the decrement
  // transaction's read set, so concurrent runs conflict and re-run.
  const guestSnap = await guestRef.get();

  // dueDate is the guest's rentDueDate at charge time. This is an approximation:
  // it reflects the due date *active when the payment posted* (the best available
  // signal — no per-charge due-date schedule history exists). Omitted when the
  // guest has no rentDueDate or the read failed.
  const guestDataForDueDate = guestSnap.exists
    ? (guestSnap.data() as GuestDoc)
    : undefined;
  const dueDate =
    typeof guestDataForDueDate?.rentDueDate === "string" &&
    guestDataForDueDate.rentDueDate.length > 0
      ? guestDataForDueDate.rentDueDate
      : undefined;

  // 1b. Reconcile the auto-pay attempt record. The scheduled collector authors
  // that record at charge time; this only confirms the outcome, so a missing id
  // means a resident-initiated payment, not an error. Non-fatal: never let a
  // reconciliation write block the rentOwed decrement below.
  const rentAttemptId = paymentIntent.metadata?.rentAttemptId;
  if (rentAttemptId) {
    try {
      await db
        .collection("rent-collection-attempts")
        .doc(rentAttemptId)
        .set(
          {
            status: "charged",
            paymentIntentId: paymentIntent.id,
            needsReconciliation: false,
            reconciledAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
    } catch (err) {
      logger.error("payment_intent.succeeded: rent attempt reconcile failed", {
        rentAttemptId,
        err: (err as Error).message,
      });
    }
  }

  // 2. Decrement guest rentOwed (integer cents), exactly once per PaymentIntent.
  //
  // FieldValue.increment is atomic against concurrent writers but NOT idempotent:
  // applying it twice for one payment credits the resident twice and the house
  // loses the difference. Stripe can deliver the same event more than once, and
  // a retry after a partial failure would re-enter this handler, so the guard
  // has to live in the data, not in the delivery path.
  //
  // The payments/{paymentIntentId} doc is the marker: a transaction reads it,
  // skips if rentApplied is already set, and otherwise decrements and sets the
  // flag in the same commit. The doc is keyed by PaymentIntent id and is already
  // written by upsertPaymentDoc in step 1 above, so this adds no new collection.
  if (!guestSnap.exists) {
    // A successful read reporting exists:false is permanent — retrying for three
    // days accomplishes nothing. Only a failed READ (above) is retried.
    logger.warn("payment_intent.succeeded: guest not found", { guestId });
    // Quarantine: the payment was captured but rentOwed was never decremented.
    // Without these keys the record is invisible to reportPaymentsNeedingReconciliation.
    // reconciledAt: null is mandatory — the sweep's == null clause matches an
    // existing null field, never a missing one. createdAt was set in step 1.
    //
    // This block must stay terminal. `reconciledAt: null` overwrites an
    // operator's resolution timestamp, which is safe only because nothing
    // re-enters here: the handler falls through to markEventDone and later
    // deliveries short-circuit in claimEvent. If this branch is ever made to
    // throw and retry, make `reconciledAt` conditional first.
    await upsertPaymentDoc(paymentIntent.id, {
      needsManualReconciliation: true,
      refusedReason: "guest_missing",
      reconciledAt: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } else {
    const guestData = guestSnap.data() as GuestDoc;

    // Before the decrement and the notifications, so if this write fails the
    // retry repeats nothing that is not idempotent.
    await backfillGuestUserIdFromGuest(paymentIntent, guestData);

    const paymentRef = db.collection("payments").doc(paymentIntent.id);
    const applied = await db.runTransaction(async (txn) => {
      const paymentSnap = await txn.get(paymentRef);
      if (paymentSnap.exists && paymentSnap.get("rentApplied") === true) {
        return false;
      }
      // Net out a refund that was handled before this payment (#198).
      const { decrement, alreadyRestored } = rentDecrementCents(
        amountCents,
        paymentSnap.exists ? paymentSnap.get("refundedAmountCents") : 0,
      );
      if (decrement > 0) {
        txn.update(guestRef, {
          rentOwed: admin.firestore.FieldValue.increment(-decrement),
        });
      }
      // The restore fields are always written or cleared, never left as a
      // client may have created them (XL-3, refundRestore.ts).
      txn.set(
        paymentRef,
        {
          ...rentAppliedFields(
            amountCents,
            alreadyRestored,
            paymentSnap.exists ? paymentSnap.get("refundRestoreAsOfMs") : undefined,
            Date.now(),
          ),
          ...(dueDate ? { dueDate } : {}),
        },
        { merge: true },
      );
      return true;
    });

    if (!applied) {
      logger.info(
        "payment_intent.succeeded: rentOwed already applied, skipping",
        { paymentIntentId: paymentIntent.id, guestId },
      );
    }

    // 3. Notify the guest
    await sendFcmToUser(
      guestData.userId,
      "Payment Received",
      `Your payment of $${amountDollars.toFixed(2)} was received.`,
      { screen: "paymentHistory", houseId },
    );

    // 4. Notify house admins
    const guestName = `${guestData.firstName} ${guestData.lastName}`;
    await sendFcmToHouseAdmins(
      houseId,
      "Rent Payment Received",
      `Resident ${guestName} paid $${amountDollars.toFixed(2)} rent.`,
      "paymentDashboard",
    );

    // 5. Send email receipt to guest (non-fatal)
    if (guestData.email) {
      try {
        const amountFormatted = amountDollars.toFixed(2);
        await sendEmail({
          from: regroupEmail,
          to: guestData.email,
          subject: "Payment Received — Regroup",
          text: `Hi ${guestData.firstName},\n\nYour rent payment of $${amountFormatted} has been received.\n\nThank you,\nRegroup`,
          html: `<p>Hi ${guestData.firstName},</p><p>Your rent payment of <strong>$${amountFormatted}</strong> has been received.</p><p>Thank you,<br>Regroup</p>`,
        });
      } catch (emailError) {
        logger.warn(
          "handlePaymentIntentSucceeded: email send failed (non-fatal)",
          { emailError },
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Event handler: payment_intent.payment_failed
// ---------------------------------------------------------------------------

const PAID_STATUSES: unknown[] = ["succeeded", "resolved_offline"];

async function handlePaymentIntentFailed(
  paymentIntent: Stripe.PaymentIntent,
): Promise<void> {
  const { guestId, houseId } = paymentIntent.metadata ?? {};

  const lastError = paymentIntent.last_payment_error;
  const failureCode = lastError?.code ?? "unknown";
  const failureMessage = lastError?.message ?? "Payment failed";
  const amountCents = paymentIntent.amount;
  const amountDollars = amountCents / 100;

  logger.error("payment_intent.payment_failed", {
    paymentIntentId: paymentIntent.id,
    failureCode,
    failureMessage,
    guestId,
    houseId,
  });

  const db = admin.firestore();

  // 1. Update payment document with failure details. A PaymentIntent can fail and
  // then succeed on a retry, and Stripe doesn't promise event order, so a failure
  // can arrive after the payment is paid. That one changes nothing and tells nobody.
  // In a transaction so a success landing now can't fall between the read and write.
  const paymentRef = db.collection("payments").doc(paymentIntent.id);
  const recorded = await db.runTransaction(async (txn) => {
    const existing = await txn.get(paymentRef);
    if (
      existing.get("rentApplied") === true ||
      PAID_STATUSES.includes(existing.get("status"))
    ) {
      return false;
    }
    txn.set(
      paymentRef,
      {
        stripePaymentIntentId: paymentIntent.id,
        houseId: houseId ?? null,
        guestId: guestId ?? null,
        ...guestUserIdField(paymentIntent.metadata?.guestUserId),
        // Cents, like every other write to this field (#82). A failed payment is
        // excluded from the analytics window by status, but the unit must still
        // agree — the resident's history reads the same field.
        amount: amountCents,
        currency: paymentIntent.currency,
        status: "failed",
        failureCode,
        failureMessage,
        // Write-once: a failure after an earlier record keeps the original date.
        // Without it a failed attempt with no earlier doc is dropped by
        // getPaymentHistory's orderBy("createdAt").
        ...(existing.get("createdAt") == null
          ? { createdAt: admin.firestore.FieldValue.serverTimestamp() }
          : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return true;
  });

  if (!recorded) {
    logger.warn("payment_intent.payment_failed: payment already paid, ignoring", {
      paymentIntentId: paymentIntent.id,
    });
    return;
  }

  if (!guestId || !houseId) {
    logger.warn(
      "payment_intent.payment_failed: missing metadata, skipping notifications",
      { paymentIntentId: paymentIntent.id },
    );
    return;
  }

  const guestSnap = await db.collection("guests").doc(guestId).get();

  if (!guestSnap.exists) {
    logger.warn("payment_intent.payment_failed: guest not found", { guestId });
    return;
  }

  const guestData = guestSnap.data() as GuestDoc;
  const guestName = `${guestData.firstName} ${guestData.lastName}`;

  // Before the notifications, so a failed write retries without re-sending.
  await backfillGuestUserIdFromGuest(paymentIntent, guestData);

  // Build context-aware user message based on failure code
  let userMessage: string;
  switch (failureCode) {
    case "card_declined": {
      const declineReason = lastError?.decline_code ?? "unknown reason";
      userMessage = `Your payment of $${amountDollars.toFixed(
        2,
      )} was declined (${declineReason}). Please update your payment method.`;
      break;
    }
    case "insufficient_funds":
      userMessage = `Your payment of $${amountDollars.toFixed(
        2,
      )} failed due to insufficient funds. Consider paying via ACH bank transfer.`;
      break;
    case "authentication_required":
      userMessage = `Your payment of $${amountDollars.toFixed(
        2,
      )} requires additional authentication. Please re-authenticate your card.`;
      break;
    default:
      userMessage = `Your payment of $${amountDollars.toFixed(
        2,
      )} failed: ${failureMessage}`;
  }

  // 2. Notify guest
  await sendFcmToUser(guestData.userId, "Payment Failed", userMessage, {
    screen: "residentPayment",
    houseId,
  });

  // 3. Notify house admins
  await sendFcmToHouseAdmins(
    houseId,
    "Payment Failed",
    `Payment of $${amountDollars.toFixed(
      2,
    )} from ${guestName} failed (${failureCode}).`,
    "paymentDashboard",
  );
}

// ---------------------------------------------------------------------------
// Event handler: charge.refunded (and charge.refund.updated)
//
// Records the cumulative refunded amount on the payment doc so analytics can net
// refunds out of gross collected (#35). Stripe's `charge.amount_refunded` is the
// running total of all refunds against the charge (in cents), so a plain merge
// is correct even when multiple refunds occur. The charge carries a reference to
// the originating PaymentIntent, which is our payments doc id.
// ---------------------------------------------------------------------------

async function handleChargeRefunded(
  charge: Stripe.Charge,
  stripeClient: Stripe,
  ctx: EventContext,
): Promise<void> {
  const paymentIntentId =
    typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : (charge.payment_intent?.id ?? null);

  if (!paymentIntentId) {
    logger.warn("charge.refunded: no payment_intent on charge — no-op", {
      chargeId: charge.id,
    });
    return;
  }

  // A late delivery from before a failed refund was reconciled may still
  // count that refund (refundFailureRent.ts): reverse only, from live data.
  if (await refundEventSupersededFor(admin.firestore(), paymentIntentId, ctx.eventCreated)) {
    logger.info("charge.refunded: payload predates a failed-refund reconcile; rent left alone", {
      paymentIntentId,
      eventId: ctx.eventId,
    });
    await reverseTransfersForRefunds(stripeClient, charge.id, ctx, owedLedgerIn(admin.firestore()));
    return;
  }

  // charge.amount_refunded is the cumulative refunded total in cents.
  const refundedAmountCents = charge.amount_refunded ?? 0;

  await upsertPaymentDoc(paymentIntentId, {
    refundedAmountCents,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  logger.info("charge.refunded: recorded refund on payment doc", {
    paymentIntentId,
    refundedAmountCents,
  });

  // A refund is paid from the platform balance; reverse the house's share of
  // the transfer so the house doesn't keep refunded rent.
  await reverseTransfersForRefunds(stripeClient, charge.id, ctx, owedLedgerIn(admin.firestore()));

  // Then put a refunded rent payment back on the resident's balance (#198).
  // After the reversal, so a failure here can't hold it up; both are
  // idempotent, so a retry of this event repeats neither.
  await restoreRefundedRent(admin.firestore(), paymentIntentId, refundedAmountCents, ctx.eventCreated);
}

// ---------------------------------------------------------------------------
// Event handler: invoice.payment_succeeded
//
// Note: In Stripe API 2026-01-28.clover, invoice.subscription is removed.
// The subscription ID is now at invoice.parent.subscription_details.subscription.
// ---------------------------------------------------------------------------

async function handleInvoicePaymentSucceeded(
  invoice: Stripe.Invoice,
  stripeClient: Stripe,
): Promise<void> {
  const stripeSubscriptionId = getSubscriptionIdFromInvoice(invoice);

  if (!stripeSubscriptionId) {
    logger.warn("invoice.payment_succeeded: no subscription on invoice", {
      invoiceId: invoice.id,
    });
    return;
  }

  const db = admin.firestore();
  const subSnap = await db
    .collection("subscriptions")
    .where("stripeSubscriptionId", "==", stripeSubscriptionId)
    .limit(1)
    .get();

  if (subSnap.empty) {
    logger.warn("invoice.payment_succeeded: subscription not found", {
      stripeSubscriptionId,
    });
    return;
  }

  // Stripe's current state, not the event's: a success Stripe doesn't confirm
  // (a later invoice has since failed) must not end grace. A failed read throws,
  // so the event fails and Stripe redelivers it.
  const fresh = await stripeClient.subscriptions.retrieve(stripeSubscriptionId);

  // Derive period end from the invoice line items (most accurate source in new API)
  const currentPeriodEnd =
    invoice.lines?.data?.[0]?.period?.end != null
      ? new Date(invoice.lines.data[0].period.end * 1000).toISOString()
      : new Date().toISOString();

  // W11: include lastUpdatedAt
  await subSnap.docs[0].ref.update({
    status: fresh.status,
    currentPeriodEnd,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  logger.info("Subscription renewal succeeded", {
    stripeSubscriptionId,
    currentPeriodEnd,
  });

  // B10: propagate Stripe's status to all operator houses; grace ends only when
  // Stripe says the subscription is live again.
  const operatorUid = await resolveOperatorUid(fresh);
  if (!operatorUid) {
    logger.warn(
      "invoice.payment_succeeded: could not resolve operator uid for house update",
      { stripeSubscriptionId },
    );
    return;
  }
  const houseStatus = operatorStatusToHouseStatus(fresh.status);
  if (houseStatus) {
    await updateHouseSubscriptionStatus(
      operatorUid,
      stripeSubscriptionId,
      houseStatus,
      houseStatus === "active" || houseStatus === "trialing" ? "clear" : undefined,
    );
  } else {
    logger.warn("invoice.payment_succeeded: status houses don't know; houses unchanged", {
      stripeSubscriptionId,
      status: fresh.status,
    });
  }
  await syncOperatorStatus(operatorUid, fresh);
}

// ---------------------------------------------------------------------------
// Event handler: invoice.payment_failed
// ---------------------------------------------------------------------------

async function handleInvoicePaymentFailed(
  invoice: Stripe.Invoice,
  stripeClient: Stripe,
): Promise<void> {
  const stripeSubscriptionId = getSubscriptionIdFromInvoice(invoice);

  if (!stripeSubscriptionId) {
    logger.warn("invoice.payment_failed: no subscription on invoice", {
      invoiceId: invoice.id,
    });
    return;
  }

  const db = admin.firestore();
  const subSnap = await db
    .collection("subscriptions")
    .where("stripeSubscriptionId", "==", stripeSubscriptionId)
    .limit(1)
    .get();

  if (subSnap.empty) {
    logger.warn("invoice.payment_failed: subscription not found", {
      stripeSubscriptionId,
    });
    return;
  }

  // Stripe's current state, not the event's: a failure Stripe has since
  // resolved (the retry or a later invoice was paid) changes nothing.
  const fresh = await stripeClient.subscriptions.retrieve(stripeSubscriptionId);
  if (fresh.status !== "past_due" && fresh.status !== "unpaid") {
    logger.info("invoice.payment_failed: already resolved in Stripe", {
      stripeSubscriptionId,
      invoiceId: invoice.id,
      status: fresh.status,
    });
    return;
  }
  // A late failure for an invoice since paid (or voided) must not set grace,
  // even while a later invoice keeps the subscription past due.
  const currentInvoice = await stripeClient.invoices.retrieve(invoice.id);
  if (currentInvoice.status === "paid" || currentInvoice.status === "void") {
    logger.info("invoice.payment_failed: this invoice is since settled", {
      stripeSubscriptionId,
      invoiceId: invoice.id,
      invoiceStatus: currentInvoice.status,
    });
    return;
  }
  const newStatus = fresh.status;

  await subSnap.docs[0].ref.update({
    status: newStatus,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const subData = subSnap.docs[0].data() as SubscriptionDoc;
  const operatorUid = subData.userId || (await resolveOperatorUid(fresh));
  if (!operatorUid) {
    logger.warn(
      "invoice.payment_failed: could not resolve operator uid for house update",
      { stripeSubscriptionId },
    );
    return;
  }

  const nextPaymentAttempt: number | null =
    invoice.next_payment_attempt ?? null;
  let notifBody = `Your Regroup subscription payment failed.`;
  if (nextPaymentAttempt != null) {
    const retryDate = new Date(nextPaymentAttempt * 1000).toLocaleDateString();
    notifBody += ` Next retry: ${retryDate}.`;
  }
  if (newStatus === "unpaid") {
    notifBody += ` Your subscription is now unpaid. Please update your billing information immediately.`;
  }
  await sendFcmToUser(
    operatorUid,
    "Subscription Payment Failed",
    notifBody,
    SUBSCRIPTION_PUSH_TARGET,
  );

  // B10: propagate past_due / unpaid to all operator houses. Grace runs 7 days
  // from the invoice's finalized_at, which a retry or late delivery can't move.
  if (newStatus === "past_due" && invoice.status_transitions?.finalized_at == null) {
    logger.warn("invoice.payment_failed: no finalized_at; grace runs from the invoice's creation", {
      stripeSubscriptionId,
      invoiceId: invoice.id,
    });
  }
  await updateHouseSubscriptionStatus(
    operatorUid,
    stripeSubscriptionId,
    newStatus,
    // Unpaid: Stripe stopped retrying, so grace ends with it.
    newStatus === "past_due" ? { finalizedAt: invoiceFinalizedAt(invoice) } : "clear",
  );
  await syncOperatorStatus(operatorUid, fresh);
}

// ---------------------------------------------------------------------------
// Event handler: customer.subscription.deleted
// ---------------------------------------------------------------------------

async function handleSubscriptionDeleted(
  subscription: Stripe.Subscription,
): Promise<void> {
  const db = admin.firestore();
  const subSnap = await db
    .collection("subscriptions")
    .where("stripeSubscriptionId", "==", subscription.id)
    .limit(1)
    .get();

  if (subSnap.empty) {
    logger.warn("customer.subscription.deleted: subscription not found", {
      stripeSubscriptionId: subscription.id,
    });
    return;
  }

  const canceledAt = subscription.canceled_at
    ? new Date(subscription.canceled_at * 1000).toISOString()
    : new Date().toISOString();

  await subSnap.docs[0].ref.update({
    status: "canceled",
    canceledAt,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // B10: propagate canceled status to all operator houses and their record.
  // Deletion is terminal, so the payload is Stripe's current state.
  const operatorUid = await resolveOperatorUid(subscription);
  if (operatorUid) {
    // A launch cancellation (a legacy test or inactive account) gets no push.
    if (!isLaunchCancellation(subscription)) {
      await sendFcmToUser(
        operatorUid,
        "Subscription Canceled",
        `Your Regroup subscription has been canceled as of ${canceledAt}. Contact support to reactivate.`,
        SUBSCRIPTION_PUSH_TARGET,
      );
    }
    // Access ends when Stripe cancels: no reader may keep granting grace.
    await updateHouseSubscriptionStatus(operatorUid, subscription.id, "canceled", "clear");
    await syncOperatorStatus(operatorUid, subscription);
  } else {
    logger.warn(
      "customer.subscription.deleted: could not resolve operator uid for house update",
      { stripeSubscriptionId: subscription.id },
    );
  }
}

// ---------------------------------------------------------------------------
// Event handlers: customer.subscription.trial_will_end and
// invoice.payment_action_required. Notices only: the status change arrives
// through customer.subscription.updated.
// ---------------------------------------------------------------------------

/** The operator for one of Regroup's subscriptions, or null when it isn't ours. */
async function operatorForSubscription(
  stripeSubscriptionId: string,
  resolve: () => Promise<Stripe.Subscription>,
): Promise<string | null> {
  const subSnap = await admin
    .firestore()
    .collection("subscriptions")
    .where("stripeSubscriptionId", "==", stripeSubscriptionId)
    .limit(1)
    .get();
  if (subSnap.empty) {
    logger.warn("subscription notice: subscription not found", { stripeSubscriptionId });
    return null;
  }
  const subData = subSnap.docs[0].data() as SubscriptionDoc;
  return subData.userId || (await resolveOperatorUid(await resolve()));
}

async function handleTrialWillEnd(subscription: Stripe.Subscription): Promise<void> {
  const operatorUid = await operatorForSubscription(subscription.id, async () => subscription);
  // A trial set to cancel won't be charged, so "you will be charged" would be wrong.
  const notice = subscription.cancel_at_period_end ? null : trialEndingNotice(subscription);
  if (operatorUid && notice) {
    await sendFcmToUser(operatorUid, notice.title, notice.body, SUBSCRIPTION_PUSH_TARGET);
  }
}

async function handlePaymentActionRequired(
  invoice: Stripe.Invoice,
  stripeClient: Stripe,
): Promise<void> {
  const stripeSubscriptionId = getSubscriptionIdFromInvoice(invoice);
  if (!stripeSubscriptionId) return;
  const operatorUid = await operatorForSubscription(stripeSubscriptionId, () =>
    stripeClient.subscriptions.retrieve(stripeSubscriptionId),
  );
  if (operatorUid) {
    await sendFcmToUser(
      operatorUid,
      PAYMENT_ACTION_NOTICE.title,
      PAYMENT_ACTION_NOTICE.body,
      SUBSCRIPTION_PUSH_TARGET,
    );
  }
}

/**
 * Past due: start grace from the latest invoice, which is the one that failed.
 * customer.subscription.updated can arrive before invoice.payment_failed, and a
 * past_due house with no deadline is denied at once. Live again: clear it.
 */
function graceFromSubscription(fresh: Stripe.Subscription): GraceUpdate | undefined {
  if (fresh.status === "active" || fresh.status === "trialing") return "clear";
  // Only an open (finalized, unpaid) invoice anchors grace: a renewal still in
  // draft, or one already paid, must not move the deadline.
  const invoice = fresh.latest_invoice;
  if (fresh.status === "past_due" && invoice && typeof invoice !== "string" && invoice.status === "open") {
    return { finalizedAt: invoiceFinalizedAt(invoice) };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Event handler: customer.subscription.updated
//
// In Stripe API 2026-01-28.clover the period end is on the subscription item
// (periodEndSeconds); billing_cycle_anchor is the cycle's start, not its end.
// ---------------------------------------------------------------------------

async function handleSubscriptionUpdated(
  subscription: Stripe.Subscription,
  stripeClient: Stripe,
): Promise<void> {
  const db = admin.firestore();
  const subSnap = await db
    .collection("subscriptions")
    .where("stripeSubscriptionId", "==", subscription.id)
    .limit(1)
    .get();

  if (subSnap.empty) {
    logger.warn("customer.subscription.updated: subscription not found", {
      stripeSubscriptionId: subscription.id,
    });
    return;
  }

  const doc = subSnap.docs[0];
  const previousData = doc.data() as SubscriptionDoc;

  // Stripe's current state, not the event's: a late, retried or out-of-order
  // event must not move the subscription backwards.
  const fresh = await stripeClient.subscriptions.retrieve(subscription.id, {
    expand: ["latest_invoice"],
  });
  const newStatus = fresh.status as SubscriptionDoc["status"];

  const periodEnd = periodEndSeconds(fresh);
  const planId = fresh.items?.data?.[0]?.price?.id ?? previousData.planId;
  const guestCount = parseInt(
    (fresh.metadata?.guestCount) ??
      String(previousData.guestCount),
    10,
  );

  await doc.ref.update({
    status: newStatus,
    // Left as stored when the event carries no period end.
    ...(periodEnd != null
      ? { currentPeriodEnd: new Date(periodEnd * 1000).toISOString() }
      : {}),
    planId,
    guestCount: isNaN(guestCount) ? previousData.guestCount : guestCount,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // B10: propagate subscription status changes to all operator houses.
  const operatorUid = await resolveOperatorUid(fresh);
  if (operatorUid) {
    // Notify the operator if the subscription moved to past_due.
    if (newStatus === "past_due" && previousData.status !== "past_due") {
      await sendFcmToUser(
        operatorUid,
        "Subscription Past Due",
        "Your Regroup subscription is now past due. Please update your payment method to avoid service interruption.",
        SUBSCRIPTION_PUSH_TARGET,
      );
    }
    const houseStatus = operatorStatusToHouseStatus(fresh.status);
    if (houseStatus) {
      await updateHouseSubscriptionStatus(
        operatorUid,
        subscription.id,
        houseStatus,
        graceFromSubscription(fresh),
      );
    } else {
      logger.warn("customer.subscription.updated: status houses don't know; houses unchanged", {
        stripeSubscriptionId: subscription.id,
        status: fresh.status,
      });
    }
    await syncOperatorStatus(operatorUid, fresh);
    await syncOperatorTier(stripeClient, operatorUid, subscription.id);
  } else {
    logger.warn(
      "customer.subscription.updated: could not resolve operator uid for house update",
      { stripeSubscriptionId: subscription.id },
    );
  }
}

// ---------------------------------------------------------------------------
// Event handler: account.updated (Stripe Connect)
// ---------------------------------------------------------------------------

/**
 * account.updated is a TRIGGER, not a source of truth.
 *
 * A v2 account emits both v1 snapshot events and v2 thin events, and the v1
 * `account.updated` snapshot still carries charges_enabled / payouts_enabled —
 * which are false on a perfectly healthy v2 recipient. Reading them off the
 * payload is what let a working house sit at `pending`. (For a v1 house those
 * flags are real, but are still display-only; transfers is what gates rent.) So the event tells us
 * *that* something changed and for which account; the authoritative state comes
 * from re-reading the account — with the API that created it (v1 or v2) — and
 * mapping its transfers capability.
 */
async function handleAccountUpdated(accountId: string): Promise<void> {
  const house = await findHouseByStripeAccountId(accountId);

  if (!house) {
    logger.info("account.updated: no house found for account", {
      accountId,
    });
    return;
  }

  const previousStatus = house.data.stripeStatus;
  const db = admin.firestore();

  let newStatus: HouseDoc["stripeStatus"];
  let chargesEnabled: boolean;
  let payoutsEnabled: boolean;
  let requirements: string[];

  const api = houseAccountApi(house.data.stripeAccountApi);
  let accountStatus: ConnectAccountStatus | null = null;
  try {
    accountStatus = await fetchConnectAccountStatus(getStripe(), accountId, api);
  } catch (err) {
    if (api === "v1" && isAccountInvalid(err)) {
      // Deleted, or this key cannot see it — Stripe does not say which, so the
      // house is left as it is (a wrong-key deploy must not disconnect every
      // house). Neither case resolves on retry, so stop Stripe re-delivering
      // for three days and leave an error an operator can act on.
      logger.error("account.updated: v1 account returned account_invalid; house left unchanged", {
        houseId: house.id,
        accountId,
        previousStatus,
      });
      throw new PermanentWebhookError(
        `account.updated: v1 account ${accountId} returned account_invalid`,
      );
    }
    if (!isResourceMissing(err)) {
      // Transient or unexpected. Rethrow so the dispatcher releases the event
      // for retry rather than recording a status we could not read.
      throw err;
    }
  }

  if (accountStatus !== null && !accountStatus.closed) {
    newStatus = accountStatus.status;
    // Display-only rows for the mobile client; see ConnectAccountStatus.
    chargesEnabled = accountStatus.chargesEnabled;
    payoutsEnabled = accountStatus.payoutsEnabled;
    requirements = Array.from(
      new Set([
        ...accountStatus.currentlyDue,
        ...accountStatus.pastDue,
        ...accountStatus.eventuallyDue,
      ]),
    );
  } else {
    // The account is gone, or Stripe has closed it (a closed account still
    // retrieves, with its last capability status intact). Leaving the house at
    // its previous status would strand it as `active` forever, which is the one
    // state that lets rent collection attempt a transfer into nothing.
    logger.warn("account.updated: account gone or closed, marking house disconnected", {
      accountId,
      previousStatus,
      closed: accountStatus?.closed ?? false,
    });
    newStatus = "disconnected";
    chargesEnabled = false;
    payoutsEnabled = false;
    requirements = [];
  }

  await db.collection("houses").doc(house.id).update({
    stripeStatus: newStatus,
    stripeChargesEnabled: chargesEnabled,
    stripePayoutsEnabled: payoutsEnabled,
    stripeRequirements: requirements,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Notify if account went from active to restricted
  if (previousStatus === "active" && newStatus === "restricted") {
    await sendFcmToHouseAdmins(
      house.id,
      "Stripe Account Restricted",
      "Your Stripe account has been restricted. Please complete the required verification steps to restore payment processing.",
      "stripeSettings",
    );
  }
}

// ---------------------------------------------------------------------------
// Event handler: payout.failed (Stripe Connect)
// ---------------------------------------------------------------------------

async function handlePayoutFailed(
  payout: Stripe.Payout,
  accountId: string | undefined,
): Promise<void> {
  // accountId comes from event.account (the connected account)
  if (!accountId) {
    logger.warn("payout.failed: no account id on event");
    return;
  }

  // Throws on a read error, so the webhook answers 5xx and Stripe retries.
  const house = await lookupHouseByStripeAccountId(accountId);
  if (!house) {
    logger.warn("payout.failed: no house found for account", { accountId });
    return;
  }

  const amountDollars = payout.amount / 100;
  const reason =
    payout.failure_message ?? payout.failure_code ?? "Unknown reason";

  await sendFcmToHouseAdmins(
    house.id,
    "Payout Failed",
    `A payout of $${amountDollars.toFixed(
      2,
    )} to your bank account failed: ${reason}. Please check your Stripe dashboard.`,
    "stripeSettings",
  );
}

// ---------------------------------------------------------------------------
// Idempotency — wrapped in a Firestore transaction to prevent race conditions
// Returns true if this event was already processed (skip further handling)
// ---------------------------------------------------------------------------

/**
 * A refusal that re-delivery can never fix — a non-USD payment on a USD ledger,
 * say. The idempotency marker stands and Stripe is answered 200, because
 * retrying for three days is noise rather than recovery. Anything else is
 * treated as transient and retried.
 */
export class PermanentWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentWebhookError";
  }
}

/**
 * `instanceof` alone is unreliable across duplicate module instances (src vs the
 * compiled lib), structured clone, or a wrap-and-rethrow, and the misclassification
 * cost is asymmetric: treating a permanent refusal as transient costs three days of
 * harmless retries, while treating a transient failure as permanent loses money.
 */
function isPermanent(err: unknown): boolean {
  return (
    err instanceof PermanentWebhookError ||
    (err as Error)?.name === "PermanentWebhookError"
  );
}

/**
 * How long a `processing` claim is honoured before another delivery may take it
 * over. Comfortably longer than any single invocation, far shorter than Stripe's
 * ~3-day retry horizon, so a crashed invocation self-heals on a later retry.
 */
const CLAIM_STALE_MS = 10 * 60 * 1000;

type ClaimOutcome = "done" | "in_flight" | "claimed";

/**
 * Two-phase idempotency claim.
 *
 * An earlier version marked the event processed up front and deleted the marker
 * if the handler threw. That delete is the weak link: a Firestore outage causes
 * the handler throw AND the delete failure together, leaving the event claimed
 * forever — Stripe's retry then sees a duplicate, gets 200, and the payment is
 * lost exactly as before the fix.
 *
 * So the marker now carries a status instead of merely existing:
 *   - `done`       — finished, or deliberately refused. Later deliveries skip it.
 *   - `processing` — a delivery is working on it. A concurrent delivery backs off
 *                    (409, so Stripe retries later) rather than reporting success.
 *                    Reclaimable once older than CLAIM_STALE_MS.
 *   - `failed`     — the handler threw. Immediately reclaimable.
 *
 * The failure path still writes, but if that write fails the doc simply stays
 * `processing` and becomes reclaimable when it goes stale. The degraded outcome
 * is "retried later" rather than "lost permanently".
 */
async function claimEvent(
  eventId: string,
  eventType: string,
): Promise<ClaimOutcome> {
  const db = admin.firestore();
  const eventRef = db.collection("webhookEvents").doc(eventId);

  return await db.runTransaction(async (txn) => {
    const snap = await txn.get(eventRef);

    if (snap.exists) {
      const status = snap.get("status");

      // Legacy markers predate the status field; treat a bare marker as done so
      // previously-processed events are never replayed.
      if (status === undefined || status === "done") {
        return "done";
      }

      if (status === "processing") {
        const claimedAtMs = snap.get("claimedAtMs");
        const fresh =
          typeof claimedAtMs === "number" &&
          Date.now() - claimedAtMs < CLAIM_STALE_MS;
        if (fresh) {
          return "in_flight";
        }
      }
      // `failed`, or a stale `processing` claim: fall through and reclaim.
    }

    txn.set(eventRef, {
      eventId,
      type: eventType,
      status: "processing",
      claimedAtMs: Date.now(),
      claimedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return "claimed";
  });
}

/** Marks the claim finished so later deliveries skip the event. */
async function markEventDone(eventId: string): Promise<void> {
  try {
    await admin
      .firestore()
      .collection("webhookEvents")
      .doc(eventId)
      .set(
        {
          status: "done",
          doneAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  } catch (err) {
    // The work succeeded; only the bookkeeping failed. The claim goes stale and
    // a later delivery may reprocess, which the per-payment rentApplied
    // transaction makes safe.
    logger.error("stripeWebhook: failed to mark the event done", {
      eventId,
      err: (err as Error).message,
    });
  }
}

/** Releases the claim after a transient failure so a retry can pick it up. */
async function markEventFailed(eventId: string): Promise<boolean> {
  try {
    await admin
      .firestore()
      .collection("webhookEvents")
      .doc(eventId)
      .set({ status: "failed" }, { merge: true });
    return true;
  } catch (err) {
    // Not fatal: the claim stays `processing` and becomes reclaimable once
    // stale, so the event is retried later rather than lost.
    logger.error("stripeWebhook: failed to release the claim; relying on staleness", {
      eventId,
      err: (err as Error).message,
    });
    return false;
  }
}

// ---------------------------------------------------------------------------
// Main exported webhook handler
// ---------------------------------------------------------------------------

export const stripeWebhook = onRequest(
  {
    // Stripe calls this URL unauthenticated; without this a deploy can leave the
    // service with no allUsers invoker and every delivery gets 403.
    invoker: "public",
    secrets: [
      STRIPE_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET,
      STRIPE_TEST_WEBHOOK_SECRET,
      SENDGRID_API_KEY,
    ],
  },
  async (req, res) => {
    // Only accept POST
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }

    // -------------------------------------------------------------------------
    // 2. Signature verification (CRITICAL — uses raw body)
    // -------------------------------------------------------------------------
    const sig = req.headers["stripe-signature"];

    if (!sig) {
      logger.warn("stripeWebhook: missing stripe-signature header");
      res.status(400).send("Webhook Error: Missing stripe-signature header");
      return;
    }

    // Resolved after the request is validated. No secret configured at all is
    // server misconfiguration, so it answers 500 — which Stripe retries — rather
    // than letting constructEvent report it as a bad signature and blame the
    // sender.
    let candidates: WebhookSecretCandidate[];
    try {
      candidates = webhookSecretCandidates("platform");
    } catch (err) {
      logger.error("stripeWebhook: webhook secret unavailable", {
        err: (err as Error).message,
      });
      await reportError(err, { kind: "webhook", handler: "stripeWebhook", reason: "secret-unavailable" });
      res.status(500).send("Webhook Error: endpoint not configured");
      return;
    }

    // Selection then mode authorization — util/verifyStripeWebhook.ts owns why,
    // util/stripeWebhookSecrets.ts owns why there is a list at all.
    // req.rawBody is provided by Firebase Cloud Functions for onRequest handlers.
    const verification = verifyStripeWebhook({
      stripe: getStripe(),
      rawBody: req.rawBody,
      signature: sig,
      candidates,
    });

    if (!verification.ok) {
      // Full detail server-side, one sanitized sentence to the caller. The
      // response must not reveal which secrets are configured, which one
      // verified, or what mode this deployment runs in.
      logger.warn(`stripeWebhook: rejected (${verification.reason})`, {
        ...verification.detail,
      });
      res.status(400).send("Webhook Error: signature verification failed");
      return;
    }

    const event = verification.event;

    // INFO, not debug: neighbouring lifecycle lines are INFO and failures WARN,
    // so at a default severity>=DEFAULT Logs Explorer filter a debug line here
    // would drop exactly the record of which mode's secret verified.
    logger.info("stripeWebhook: signature verified", {
      verifiedWith: verification.verifiedWith,
      mode: verification.mode,
    });

    // -------------------------------------------------------------------------
    // 3. Idempotency check (transaction-safe)
    // -------------------------------------------------------------------------
    let outcome: ClaimOutcome;
    try {
      outcome = await claimEvent(event.id, event.type);
    } catch (err) {
      // If idempotency check itself fails, we log and continue processing
      // (better to process twice than to miss an event)
      logger.error("stripeWebhook: idempotency check failed", {
        eventId: event.id,
        err: (err as Error).message,
      });
      await reportError(err, {
        kind: "webhook",
        handler: "stripeWebhook",
        eventType: event.type,
        reason: "idempotency-check-failed",
      });
      outcome = "claimed";
    }

    if (outcome === "in_flight") {
      // Another delivery of this same event is mid-flight. Answering 200 here
      // would tell Stripe the work is done while the in-flight attempt may still
      // fail, so ask for a retry instead.
      logger.info("stripeWebhook: event already in flight, asking for a retry", {
        eventId: event.id,
        type: event.type,
      });
      res.status(409).send({ error: "event in flight" });
      return;
    }

    if (outcome === "done") {
      logger.info("stripeWebhook: duplicate event ignored", {
        eventId: event.id,
        type: event.type,
      });
      res.status(200).send({ received: true, duplicate: true });
      return;
    }

    // -------------------------------------------------------------------------
    // 4. Route to event-specific handler
    // -------------------------------------------------------------------------
    logger.info("stripeWebhook: processing event", {
      eventId: event.id,
      type: event.type,
    });

    const reversalCtx: EventContext = {
      eventId: event.id,
      eventType: event.type,
      account: event.account,
      livemode: event.livemode,
      deployedLivemode: deployedStripeMode() === "live",
      eventCreated: event.created,
    };

    try {
      switch (event.type) {
        // --- Payment events (Stripe Connect) ---
        case "payment_intent.succeeded":
          await handlePaymentIntentSucceeded(
            event.data.object,
          );
          break;

        case "payment_intent.payment_failed":
          await handlePaymentIntentFailed(
            event.data.object,
          );
          break;

        // A rent dispute's lifecycle: money first, then the resident's
        // balance, then the record and the house's notice
        // (paymentDisputeEvents.ts). funds_withdrawn catches an inquiry that
        // escalates after its created event took no money.
        case "charge.dispute.created":
          await handlePaymentDisputeEvent("created", event.data.object, {
            stripe: getStripe(),
            db: admin.firestore(),
            ctx: reversalCtx,
            ledger: owedLedgerIn(admin.firestore()),
          });
          break;

        case "charge.dispute.funds_withdrawn":
          await handlePaymentDisputeEvent("funds_withdrawn", event.data.object, {
            stripe: getStripe(),
            db: admin.firestore(),
            ctx: reversalCtx,
            ledger: owedLedgerIn(admin.firestore()),
          });
          break;

        case "charge.refunded":
          await handleChargeRefunded(
            event.data.object,
            getStripe(),
            reversalCtx,
          );
          break;

        // A refund that was pending when charge.refunded fired settles here,
        // and one that fails later arrives here too (refundFailure.ts).
        // charge.refund.updated is deprecated and sent only for "selected
        // payment methods"; Stripe's docs say to listen to refund.updated for
        // every refund (XL-15). Both run the same steps, which are idempotent
        // (reversals keyed per refund id, failures recorded once per refund),
        // so an update Stripe sends as both events changes nothing twice.
        case "charge.refund.updated":
        case "refund.updated": {
          const refund = event.data.object;
          const chargeId =
            typeof refund.charge === "string"
              ? refund.charge
              : refund.charge?.id;
          // Both steps run whatever the other does (a failed push must not
          // hold up a reversal, nor a held-up reversal this refund's failure);
          // then the first error fails the event for a retry.
          const steps: Array<() => Promise<unknown>> = [];
          if (refundDidFail(refund.status)) {
            steps.push(() =>
              handleRefundFailed(refund, {
                stripe: getStripe(),
                db: admin.firestore(),
                ctx: reversalCtx,
              }),
            );
          }
          if (chargeId) {
            steps.push(() =>
              reverseTransfersForRefunds(
                getStripe(),
                chargeId,
                reversalCtx,
                owedLedgerIn(admin.firestore()),
              ),
            );
          }
          let firstError: Error | null = null;
          for (const step of steps) {
            try {
              await step();
            } catch (err) {
              firstError ??= err instanceof Error ? err : new Error(String(err));
            }
          }
          if (firstError) throw firstError;
          break;
        }

        // A refund that failed after it was made: pay the house back, take
        // the restored rent off again, tell the owners (refundFailure.ts).
        case "refund.failed":
          await handleRefundFailed(event.data.object, {
            stripe: getStripe(),
            db: admin.firestore(),
            ctx: reversalCtx,
          });
          break;

        case "charge.dispute.closed":
          await handlePaymentDisputeEvent("closed", event.data.object, {
            stripe: getStripe(),
            db: admin.firestore(),
            ctx: reversalCtx,
            ledger: owedLedgerIn(admin.firestore()),
          });
          break;

        // --- Subscription events (RATS platform) ---
        case "invoice.payment_succeeded":
          await handleInvoicePaymentSucceeded(
            event.data.object,
            getStripe(),
          );
          break;

        case "invoice.payment_failed":
          await handleInvoicePaymentFailed(
            event.data.object,
            getStripe(),
          );
          break;

        case "customer.subscription.trial_will_end":
          await handleTrialWillEnd(event.data.object);
          break;

        case "invoice.payment_action_required":
          await handlePaymentActionRequired(
            event.data.object,
            getStripe(),
          );
          break;

        case "customer.subscription.deleted":
          await handleSubscriptionDeleted(
            event.data.object,
          );
          break;

        case "customer.subscription.created":
        case "customer.subscription.updated":
          await handleSubscriptionUpdated(
            event.data.object,
            getStripe(),
          );
          break;

        // --- Stripe Connect account events ---
        case "account.updated":
          await handleAccountUpdated(
            (event.data.object).id,
          );
          break;

        case "payout.failed":
          await handlePayoutFailed(
            event.data.object,
            event.account ?? undefined,
          );
          break;

        default:
          logger.info("stripeWebhook: unhandled event type (ignored)", {
            type: event.type,
          });
      }
    } catch (err) {
      if (!isPermanent(err)) {
        // Transient. The claim was taken before the handler ran, so answering
        // 200 here would lose a real payment permanently.
        const released = await markEventFailed(event.id);
        logger.error("stripeWebhook: event handler threw, released for retry", {
          eventId: event.id,
          type: event.type,
          released,
          err: (err as Error).message,
          stack: (err as Error).stack,
        });
        await reportError(err, {
          kind: "webhook",
          handler: "stripeWebhook",
          eventType: event.type,
          reason: "handler-threw",
        });
        res.status(500).send({ error: "handler failed" });
        return;
      }
      // Re-delivery can never succeed, so fall through: the claim is marked done
      // below and Stripe is told to stop rather than retry for three days.
      logger.error("stripeWebhook: refused the event", {
        eventId: event.id,
        type: event.type,
        err: (err as Error).message,
      });
      await reportError(err, {
        kind: "webhook",
        handler: "stripeWebhook",
        eventType: event.type,
        reason: "permanent-failure",
      });
    }

    await markEventDone(event.id);
    res.status(200).send({ received: true });
  },
);

// ---------------------------------------------------------------------------
// handleStripeConnectWebhook
//
// Receives Stripe Connect account events sent to a separate webhook endpoint.
// Uses STRIPE_CONNECT_WEBHOOK_SECRET (distinct from the platform webhook secret)
// so Connect events are verified and routed independently.
//
// Handled event types:
//   account.updated              — syncs Connect account status to Firestore
//   account.application.deauthorized — marks house Stripe account as disconnected.
//     Legacy safety net: this event belongs to OAuth-connected accounts. Houses
//     created by connectStripeAccount are API-created (v1 controller-property
//     accounts or v2 recipients), are never deauthorized, so it is not
//     expected to fire for them.
// ---------------------------------------------------------------------------

async function handleAccountDeauthorized(accountId: string): Promise<void> {
  const house = await findHouseByStripeAccountId(accountId);
  if (!house) {
    logger.warn(
      "account.application.deauthorized: no house found for account",
      { accountId },
    );
    return;
  }

  const db = admin.firestore();
  await db
    .collection("houses")
    .doc(house.id)
    .update({
      stripeStatus: "disconnected" as HouseDoc["stripeStatus"],
      stripeChargesEnabled: false,
      stripePayoutsEnabled: false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

  logger.info(
    "account.application.deauthorized: house Stripe account disconnected",
    {
      accountId,
      houseId: house.id,
    },
  );
}

export const handleStripeConnectWebhook = onRequest(
  {
    invoker: "public",
    secrets: [
      STRIPE_SECRET_KEY,
      STRIPE_CONNECT_WEBHOOK_SECRET,
      STRIPE_CONNECT_TEST_WEBHOOK_SECRET,
    ],
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }

    const sig = req.headers["stripe-signature"];
    if (!sig) {
      logger.warn(
        "handleStripeConnectWebhook: missing stripe-signature header",
      );
      res.status(400).send("Webhook Error: Missing stripe-signature header");
      return;
    }
    let connectCandidates: WebhookSecretCandidate[];
    try {
      connectCandidates = webhookSecretCandidates("connect");
    } catch (err) {
      logger.error("handleStripeConnectWebhook: webhook secret unavailable", {
        err: (err as Error).message,
      });
      await reportError(err, { kind: "webhook", handler: "handleStripeConnectWebhook", reason: "secret-unavailable" });
      res.status(500).send("Webhook Error: endpoint not configured");
      return;
    }

    // Same helper, same guarantees as the platform handler above.
    const verification = verifyStripeWebhook({
      stripe: getStripe(),
      rawBody: req.rawBody,
      signature: sig,
      candidates: connectCandidates,
    });

    if (!verification.ok) {
      logger.warn(
        `handleStripeConnectWebhook: rejected (${verification.reason})`,
        { ...verification.detail },
      );
      res.status(400).send("Webhook Error: signature verification failed");
      return;
    }

    const event = verification.event;

    logger.info("handleStripeConnectWebhook: signature verified", {
      verifiedWith: verification.verifiedWith,
      mode: verification.mode,
    });

    logger.info("handleStripeConnectWebhook: processing Connect event", {
      eventId: event.id,
      type: event.type,
    });

    // Idempotency check (transaction-safe) — Stripe retries Connect events, and
    // replaying account.application.deauthorized after a reconnect would wrongly
    // disconnect a re-onboarded account. Mirrors the platform webhook handler.
    let outcome: ClaimOutcome;
    try {
      outcome = await claimEvent(event.id, event.type);
    } catch (err) {
      logger.error("handleStripeConnectWebhook: idempotency check failed", {
        eventId: event.id,
        err: (err as Error).message,
      });
      await reportError(err, {
        kind: "webhook",
        handler: "handleStripeConnectWebhook",
        eventType: event.type,
        reason: "idempotency-check-failed",
      });
      outcome = "claimed";
    }

    if (outcome === "in_flight") {
      // Another delivery of this same event is mid-flight. Answering 200 here
      // would tell Stripe the work is done while the in-flight attempt may still
      // fail, so ask for a retry instead.
      logger.info("stripeWebhook: event already in flight, asking for a retry", {
        eventId: event.id,
        type: event.type,
      });
      res.status(409).send({ error: "event in flight" });
      return;
    }

    if (outcome === "done") {
      logger.info("handleStripeConnectWebhook: duplicate event ignored", {
        eventId: event.id,
        type: event.type,
      });
      res.status(200).send({ received: true, duplicate: true });
      return;
    }

    try {
      switch (event.type) {
        case "account.updated":
          await handleAccountUpdated(
            (event.data.object).id,
          );
          break;

        case "account.application.deauthorized":
          // For Connect deauthorization, the connected account ID is on
          // event.account (not the data object, which is a Stripe.Application).
          await handleAccountDeauthorized(event.account ?? "");
          break;

        // A house's failed bank payout. Only Connect events carry
        // event.account, so the platform endpoint's case above can only see
        // the platform's own payouts, which belong to no house.
        case "payout.failed":
          await handlePayoutFailed(
            event.data.object,
            event.account ?? undefined,
          );
          break;

        default:
          logger.info(
            "handleStripeConnectWebhook: unhandled Connect event type (ignored)",
            {
              type: event.type,
            },
          );
      }
    } catch (err) {
      if (!isPermanent(err)) {
        const released = await markEventFailed(event.id);
        logger.error(
          "handleStripeConnectWebhook: event handler threw, released for retry",
          {
            eventId: event.id,
            type: event.type,
            released,
            err: (err as Error).message,
            stack: (err as Error).stack,
          },
        );
        await reportError(err, {
          kind: "webhook",
          handler: "handleStripeConnectWebhook",
          eventType: event.type,
          reason: "handler-threw",
        });
        res.status(500).send({ error: "handler failed" });
        return;
      }
      logger.error("handleStripeConnectWebhook: refused the event", {
        eventId: event.id,
        type: event.type,
        err: (err as Error).message,
      });
      await reportError(err, {
        kind: "webhook",
        handler: "handleStripeConnectWebhook",
        eventType: event.type,
        reason: "permanent-failure",
      });
    }

    await markEventDone(event.id);
    res.status(200).send({ received: true });
  },
);
