/**
 * Firestore Security Rules Tests — who may record a payment.
 *
 * Staff record a cash, check, Venmo or Zelle payment as a payments record plus a
 * rentOwed decrement, in one batch (app services/payments recordManualPayment).
 * Only a manager or above may (owner decision 2026-11-10: peer leaders do not
 * record payments at launch). A peer leader paying their own rent by card still
 * writes the pending record the app keeps for it (recordRentPayment); the Stripe
 * webhook writes the real one.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "npm --prefix .. run test:rules -- manualPayments"
 */

import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, increment, setDoc, writeBatch } from 'firebase/firestore';
import { ADMIN, HOUSE, OWNER, PEER, RESIDENT, useRentRulesEnv } from './rentRulesHarness';

const rules = useRentRulesEnv('demo-manual-payments-rules-test');
const as = rules.as;

const manualPayment = (uid: string, id: string) => {
  const db = as(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, `payments/${id}`), {
    id,
    guestId: 'gResident',
    houseId: HOUSE,
    guestUserId: RESIDENT,
    amount: 5000,
    currency: 'usd',
    status: 'succeeded',
    description: 'Manual Payment — Cash',
    createdAt: '2026-11-10T00:00:00.000Z',
  });
  batch.update(doc(db, 'guests/gResident'), { rentOwed: increment(-5000) });
  return batch.commit();
};

const pendingCardRecord = (uid: string, guestUserId: string, status = 'pending') =>
  setDoc(doc(as(uid), 'payments/pi_test_1'), {
    id: 'pi_test_1',
    guestId: 'gPeer',
    houseId: HOUSE,
    guestUserId,
    amount: 20000,
    status,
    description: 'Rent Payment',
    createdAt: '2026-11-10T00:00:00.000Z',
  });

describe('payments: recording a payment', () => {
  it('a manager records a manual payment', () => assertSucceeds(manualPayment(ADMIN, 'm1')));
  it('an owner records a manual payment', () => assertSucceeds(manualPayment(OWNER, 'm2')));
  it('a peer leader cannot record a manual payment', () => assertFails(manualPayment(PEER, 'm3')));
  it('a peer leader cannot write the payment record alone either', () =>
    assertFails(
      setDoc(doc(as(PEER), 'payments/m4'), {
        guestId: 'gResident',
        houseId: HOUSE,
        guestUserId: RESIDENT,
        amount: 5000,
        status: 'succeeded',
      }),
    ));
  it('a resident cannot record a payment', () => assertFails(manualPayment(RESIDENT, 'm5')));
});

describe("payments: a peer leader's own card payment", () => {
  it('a peer leader writes the pending record for their own card payment', () =>
    assertSucceeds(pendingCardRecord(PEER, PEER)));
  it("a peer leader cannot write a pending record for another resident's payment", () =>
    assertFails(pendingCardRecord(PEER, RESIDENT)));
  it('a peer leader cannot write their own record as succeeded', () =>
    assertFails(pendingCardRecord(PEER, PEER, 'succeeded')));
});

// XL-3: a client create carries exactly what its app writer sends, so no
// server-owned field (refundRestoredCents, refundedAmountCents, disputed, ...)
// can be seeded on a record the webhook later merges into and trusts.
describe('payments: a client create carries only the app writer fields', () => {
  it('a peer leader cannot seed refundRestoredCents on their pending record', () =>
    assertFails(
      setDoc(doc(as(PEER), 'payments/pi_test_2'), {
        id: 'pi_test_2',
        guestId: 'gPeer',
        houseId: HOUSE,
        guestUserId: PEER,
        amount: 20000,
        status: 'pending',
        description: 'Rent Payment',
        createdAt: '2026-11-10T00:00:00.000Z',
        stripePaymentIntentId: 'pi_test_2',
        refundRestoredCents: 9999999,
      }),
    ));
  it('a peer leader writes the pending record keyed by its PaymentIntent id', () =>
    assertSucceeds(
      setDoc(doc(as(PEER), 'payments/pi_test_3'), {
        id: 'pi_test_3',
        guestId: 'gPeer',
        houseId: HOUSE,
        guestUserId: PEER,
        amount: 20000,
        status: 'pending',
        description: 'Rent Payment',
        createdAt: '2026-11-10T00:00:00.000Z',
        stripePaymentIntentId: 'pi_test_3',
      }),
    ));
  it('a pending record may not name another PaymentIntent than its id', () =>
    assertFails(
      setDoc(doc(as(PEER), 'payments/pi_test_4'), {
        id: 'pi_test_4',
        guestId: 'gPeer',
        houseId: HOUSE,
        guestUserId: PEER,
        amount: 20000,
        status: 'pending',
        createdAt: '2026-11-10T00:00:00.000Z',
        stripePaymentIntentId: 'pi_someone_else',
      }),
    ));
  it('a manager writes the pending record for their own card payment', () =>
    assertSucceeds(pendingCardRecord(ADMIN, ADMIN)));
  it('a manager cannot seed a server field on a manual payment', () => {
    const db = as(ADMIN);
    return assertFails(
      setDoc(doc(db, 'payments/m6'), {
        id: 'm6',
        guestId: 'gResident',
        houseId: HOUSE,
        guestUserId: RESIDENT,
        amount: 5000,
        currency: 'usd',
        status: 'succeeded',
        description: 'Manual Payment — Cash',
        createdAt: '2026-11-10T00:00:00.000Z',
        refundedAmountCents: 5000,
      }),
    );
  });
  it('a manual payment is recorded as succeeded, not another status', () =>
    assertFails(
      setDoc(doc(as(ADMIN), 'payments/m7'), {
        id: 'm7',
        guestId: 'gResident',
        houseId: HOUSE,
        guestUserId: RESIDENT,
        amount: 5000,
        currency: 'usd',
        status: 'refunded',
        description: 'Manual Payment — Cash',
        createdAt: '2026-11-10T00:00:00.000Z',
      }),
    ));
  it('a manual payment amount is a positive whole number of cents', () =>
    assertFails(
      setDoc(doc(as(ADMIN), 'payments/m8'), {
        id: 'm8',
        guestId: 'gResident',
        houseId: HOUSE,
        guestUserId: RESIDENT,
        amount: 50.5,
        currency: 'usd',
        status: 'succeeded',
        description: 'Manual Payment — Cash',
        createdAt: '2026-11-10T00:00:00.000Z',
      }),
    ));
  it("a record's id field must be its document id", () =>
    assertFails(
      setDoc(doc(as(ADMIN), 'payments/m9'), {
        id: 'other',
        guestId: 'gResident',
        houseId: HOUSE,
        guestUserId: RESIDENT,
        amount: 5000,
        currency: 'usd',
        status: 'succeeded',
        description: 'Manual Payment — Cash',
        createdAt: '2026-11-10T00:00:00.000Z',
      }),
    ));
});
