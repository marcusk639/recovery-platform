import firestore from '@react-native-firebase/firestore';
import type {FirebaseFirestoreTypes} from '@react-native-firebase/firestore';
import {logger} from '../utils/logger';

/**
 * The amount charged, in dollars. createStripePaymentIntent stores it on the
 * donation in whole cents, the same number it sent to Stripe.
 */
function chargedDollars(cents: unknown): number {
  if (typeof cents !== 'number' || !Number.isInteger(cents) || cents <= 0) {
    throw new Error('Donation amount is invalid');
  }
  return cents / 100;
}

/**
 * Credits a group's treasury for one card donation, exactly once.
 *
 * The app can report one payment as succeeded twice (the payment sheet and
 * Stripe's 3-D Secure return link), so the credit and the donation's
 * `treasuryCredited` marker are written in one transaction, which does
 * nothing when the marker is already set. The marker is not `status`: the
 * Stripe webhook sets `status: 'completed'` without crediting the treasury.
 *
 * The amount credited is the one charged, read from the donation;
 * `shownDollars` (what the app thinks it charged) is only compared with it.
 */
export async function creditDonationOnce(
  groupId: string,
  donationId: string,
  shownDollars: number,
): Promise<void> {
  const db = firestore();
  const groupRef = db.collection('groups').doc(groupId);
  const donationRef = groupRef.collection('donations').doc(donationId);

  await db.runTransaction(async tx => {
    const snapshot = await tx.get(donationRef);
    if (!snapshot.exists) {
      logger.error('Donation document not found', donationId);
      throw new Error('Donation record not found');
    }
    const donation = snapshot.data() ?? {};
    if (donation.treasuryCredited === true) {
      logger.warn('Donation already credited to the treasury; skipping');
      return;
    }
    const amount = chargedDollars(donation.amount);
    if (amount !== shownDollars) {
      logger.warn('Donation amount differs from the app; crediting the charge');
    }
    tx.update(groupRef, treasuryCredit(amount));
    tx.update(donationRef, creditedMarker(donation.status));
  });
}

const increment = (n: number) => firestore.FieldValue.increment(n);
const serverTimestamp = () => firestore.FieldValue.serverTimestamp();

function treasuryCredit(amount: number): FirebaseFirestoreTypes.DocumentData {
  return {
    'treasury.balance': increment(amount),
    'treasury.monthlyIncome': increment(amount),
    'treasury.summary.monthlyIncome': increment(amount),
    'treasury.summary.lastUpdated': serverTimestamp(),
  };
}

/** Keeps the webhook's completedAt when it already marked the donation. */
function creditedMarker(status: unknown): FirebaseFirestoreTypes.DocumentData {
  const completion =
    status === 'completed'
      ? {}
      : {status: 'completed', completedAt: serverTimestamp()};
  return {
    ...completion,
    treasuryCredited: true,
    treasuryCreditedAt: serverTimestamp(),
  };
}
