// A rent payment lost for good to a dispute (a card dispute lost, or an ACH
// reversal, which is final) puts the rent back on the resident's balance: the
// resident got the money back, so the house is owed it again. One cap is
// shared with refunds: together they never restore more than the payment took
// off the balance.
jest.mock('firebase-admin', () => ({
  firestore: { FieldValue: { increment: (n: number) => ({ __increment: n }) } },
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn() },
}));

import {
  rentRestoredFor,
  restoreDisputedRent,
  undoDisputedRent,
} from '../../webhooks/disputeRentRestore';
import { restoreRefundedRent } from '../../webhooks/refundRestore';

type Doc = Record<string, any>;

// Just enough Firestore for one transaction. update() takes dotted paths.
function fakeDb(docs: Record<string, Doc>) {
  const read = (path: string) => ({
    exists: path in docs,
    get: (field: string) =>
      field.split('.').reduce((n: any, k) => (n == null ? undefined : n[k]), docs[path]),
  });
  const ref = (path: string) => ({ path, get: async () => read(path) });
  const write = (path: string, data: Doc) => {
    const target = (docs[path] = docs[path] ?? {});
    for (const [key, value] of Object.entries(data)) {
      const parts = key.split('.');
      let node = target;
      for (const p of parts.slice(0, -1)) node = node[p] = node[p] ?? {};
      const leaf = parts[parts.length - 1];
      node[leaf] =
        value && typeof value === 'object' && '__increment' in value
          ? (node[leaf] ?? 0) + value.__increment
          : value;
    }
  };
  return {
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
    runTransaction: async (fn: (txn: any) => Promise<any>) =>
      fn({
        get: async ({ path }: { path: string }) => ({
          exists: path in docs,
          get: (field: string) =>
            field.split('.').reduce((n: any, k) => (n == null ? undefined : n[k]), docs[path]),
        }),
        update: ({ path }: { path: string }, data: Doc) => write(path, data),
        set: ({ path }: { path: string }, data: Doc) => write(path, data),
      }),
  } as any;
}

const rentPayment = (extra: Doc = {}): Record<string, Doc> => ({
  'payments/pi_1': {
    guestId: 'g1',
    amount: 15000,
    rentApplied: true,
    rentAppliedAmountCents: 15000,
    ...extra,
  },
  'guests/g1': { rentOwed: 0 },
});

describe('restoreDisputedRent', () => {
  it("puts a lost dispute's amount back on the balance", async () => {
    const docs = rentPayment();
    expect(await restoreDisputedRent(fakeDb(docs), 'pi_1', 'dp_1', 15000)).toBe(15000);
    expect(docs['guests/g1'].rentOwed).toBe(15000);
    expect(docs['payments/pi_1'].disputeRestoredCents).toBe(15000);
    expect(docs['payments/pi_1'].disputeRestores).toEqual({ dp_1: 15000 });
  });

  it('restores once per dispute, however many events arrive', async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000);
    expect(await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000)).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(15000);
  });

  it('after a partial refund, restores only what the refund left', async () => {
    // $50 refunded (and restored), then the remaining $100 disputed and lost.
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreRefundedRent(db, 'pi_1', 5000);
    expect(await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000)).toBe(10000);
    expect(docs['guests/g1'].rentOwed).toBe(15000);
  });

  it('a refund after a lost dispute restores nothing past the payment', async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 10000);
    expect(await restoreRefundedRent(db, 'pi_1', 15000)).toBe(5000);
    expect(docs['guests/g1'].rentOwed).toBe(15000);
  });

  it('records a dispute that the cap leaves nothing for, so a retry adds nothing', async () => {
    const docs = rentPayment({ refundRestoredCents: 15000 });
    const db = fakeDb(docs);
    expect(await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000)).toBe(0);
    expect(docs['payments/pi_1'].disputeRestores).toEqual({ dp_1: 0 });
    expect(docs['guests/g1'].rentOwed).toBe(0);
  });

  it('leaves the balance alone for a payment that never lowered rent', async () => {
    const docs = rentPayment({ rentApplied: undefined });
    expect(await restoreDisputedRent(fakeDb(docs), 'pi_1', 'dp_1', 15000)).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(0);
  });

  it('skips, without throwing, a payment doc or resident that is gone', async () => {
    const noPayment: Record<string, Doc> = { 'guests/g1': { rentOwed: 0 } };
    expect(await restoreDisputedRent(fakeDb(noPayment), 'pi_1', 'dp_1', 15000)).toBe(0);
    const noGuest = rentPayment();
    delete noGuest['guests/g1'];
    expect(await restoreDisputedRent(fakeDb(noGuest), 'pi_1', 'dp_1', 15000)).toBe(0);
    expect(noGuest['guests/g1']).toBeUndefined();
  });

  it("refuses an id that can't be a field name rather than writing a wrong path", async () => {
    const docs = rentPayment();
    expect(await restoreDisputedRent(fakeDb(docs), 'pi_1', 'dp.1', 15000)).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(0);
  });
});

describe('undoDisputedRent: a dispute won after its rent was put back', () => {
  // Defensive, not expected to run: Stripe documents ACH disputes as final
  // (https://docs.stripe.com/payments/ach-direct-debit#disputes), and its
  // proof-of-authorization case is an inquiry, which never restores rent.
  // If a dispute that restored rent ever does close won, the payment stands:
  // the share goes back to the house and the rent comes off the resident's
  // balance again, or the house is paid twice.
  it('takes back exactly what that dispute put on the balance, once', async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000);

    expect(await undoDisputedRent(db, 'pi_1', 'dp_1')).toBe(15000);
    expect(await undoDisputedRent(db, 'pi_1', 'dp_1')).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(0);
    expect(docs['payments/pi_1']).toMatchObject({
      disputeRestoredCents: 0,
      disputeRestores: { dp_1: 0 },
      disputeRestoreUndone: { dp_1: 15000 },
    });
  });

  it('leaves another dispute and the refunds alone', async () => {
    const docs = rentPayment({ refundRestoredCents: 2000 });
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 5000);
    await restoreDisputedRent(db, 'pi_1', 'dp_2', 3000);

    expect(await undoDisputedRent(db, 'pi_1', 'dp_1')).toBe(5000);
    expect(docs['guests/g1'].rentOwed).toBe(3000);
    expect(docs['payments/pi_1']).toMatchObject({
      disputeRestoredCents: 3000,
      refundRestoredCents: 2000,
    });
  });

  it('a restore after the undo adds nothing (the dispute is done)', async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000);
    await undoDisputedRent(db, 'pi_1', 'dp_1');

    expect(await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000)).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(0);
  });

  it('does nothing for a dispute that never put rent back', async () => {
    const docs = rentPayment();
    expect(await undoDisputedRent(fakeDb(docs), 'pi_1', 'dp_1')).toBe(0);
    expect(docs['guests/g1'].rentOwed).toBe(0);
  });
});

describe('rentRestoredFor', () => {
  it("is what the dispute put back on the balance, also on a retry's second look", async () => {
    const docs = rentPayment({ refundRestoredCents: 5000 });
    const db = fakeDb(docs);
    await restoreDisputedRent(db, 'pi_1', 'dp_1', 15000);
    expect(await rentRestoredFor(db, 'pi_1', 'dp_1')).toBe(10000);
    expect(await rentRestoredFor(db, 'pi_1', 'dp_2')).toBe(0);
    expect(await rentRestoredFor(db, 'pi_2', 'dp_1')).toBe(0);
  });
});
