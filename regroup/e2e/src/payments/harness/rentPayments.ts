/**
 * A resident pays rent through createPaymentIntent, as the app does, and the
 * webhook applies it; plus house staff below the owner. Shared by the rent
 * refund suites (rentRefunds, rentRefundCallable).
 */
import type Stripe from 'stripe';
import { getAuth } from 'firebase-admin/auth';
import { callAs } from './callables';
import { adminApp, adminDb, seedResident, SeededHouse, SeededResident, uniqueId } from './fixtures';
import { deliverType, docData, nowS } from './flows';
import { confirmWithCard, paymentIntentId } from './payWithTestCard';

type RentCard = 'pm_card_visa' | 'pm_card_refundFail' | 'pm_card_pendingRefund';
import { waitFor } from './waitFor';

export type PaidRent = {
  r: SeededResident;
  pi: string;
  charge: Stripe.Charge;
  transferId: string;
  since: number;
};

// Stripe's test bank account that succeeds (docs.stripe.com/payments/ach-direct-debit/accept-a-payment).
const TEST_BANK = {
  routing_number: '110000000',
  account_number: '000123456789',
  account_holder_type: 'individual',
} as const;

/** What the Payment Sheet does with a bank account: confirms with an accepted mandate. */
async function confirmWithBank(stripe: Stripe, pi: string): Promise<void> {
  const confirmed = await stripe.paymentIntents.confirm(pi, {
    payment_method_data: {
      type: 'us_bank_account',
      us_bank_account: TEST_BANK,
      billing_details: { name: 'Test Resident' },
    },
    mandate_data: { customer_acceptance: { type: 'offline' } },
  });
  // Without Financial Connections Stripe verifies the account by microdeposit; SM11AA is
  // its test descriptor code.
  if (confirmed.next_action?.type === 'verify_with_microdeposits') {
    await stripe.paymentIntents.verifyMicrodeposits(pi, { descriptor_code: 'SM11AA' });
  }
}

/** A resident pays `amount` through createPaymentIntent, as the app does, and the webhook applies it. */
export async function payRent(
  stripe: Stripe,
  house: SeededHouse,
  amount: number,
  method: 'card' | 'us_bank_account' = 'card',
  card: RentCard = 'pm_card_visa',
): Promise<PaidRent> {
  const r = await seedResident(house, { rentOwed: amount });
  const since = nowS() - 5;
  const res = await callAs(r.uid, 'createPaymentIntent', {
    guestId: r.guestId,
    houseId: r.houseId,
    amount,
    idempotencyKey: `${r.guestId}-${r.houseId}-${new Date().toISOString().slice(0, 10)}-${amount}`,
    paymentMethodType: method,
  });
  if (res.errorCode) throw new Error(`createPaymentIntent: ${res.errorCode}: ${res.errorMessage}`);
  const secret = (res.data as { clientSecret: string }).clientSecret;
  const pi = paymentIntentId(secret);
  if (method === 'card') await confirmWithCard(stripe, secret, card);
  else await confirmWithBank(stripe, pi);
  // ACH sits in processing until the sandbox settles it.
  await waitFor(
    () => stripe.paymentIntents.retrieve(pi),
    (i) => i.status === 'succeeded',
    method === 'card' ? 30000 : 240000,
  );
  await deliverType(stripe, { since, objectId: pi, type: 'payment_intent.succeeded' });
  expect((await docData(`guests/${r.guestId}`)).rentOwed).toBe(0);
  const intent = await stripe.paymentIntents.retrieve(pi);
  // The transfer appears a moment after the charge succeeds.
  const charge = await waitFor(
    () => stripe.charges.retrieve(intent.latest_charge as string),
    (c) => typeof c.transfer === 'string',
  );
  return { r, pi, charge, transferId: charge.transfer as string, since };
}

/**
 * A manager or peer leader of the house, as an invitation leaves one: the
 * admin claim and the house-roles record. Named, so a push can name them.
 */
export async function seedStaff(
  house: SeededHouse,
  tier: 'manager' | 'peerLeader',
): Promise<{ uid: string }> {
  const uid = uniqueId(tier);
  const auth = getAuth(adminApp());
  await auth.createUser({ uid, email: `${uid}@rats-e2e.invalid`, emailVerified: true });
  await auth.setCustomUserClaims(uid, { admin: { [house.id]: true } });
  await adminDb()
    .doc(`users/${uid}`)
    .set({
      id: uid,
      uid,
      firstName: 'Test',
      lastName: tier === 'manager' ? 'Manager' : 'Peer',
      isAdmin: true,
      isSuperAdmin: false,
      isGuest: false,
    });
  await adminDb().doc(`house-roles/${house.id}_${uid}`).set({
    houseId: house.id,
    uid,
    tier,
    grantedBy: house.ownerUid,
    grantedAt: new Date().toISOString(),
    via: 'seed',
  });
  return { uid };
}
