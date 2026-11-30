// paymentDisputes/{disputeId}: the platform's record of a rent dispute
// (server-only; the rules' default deny keeps clients out). Named apart from
// `disputes`, which is the house activity-dispute model. It remembers which
// notices went out, so created, funds_withdrawn and their redeliveries tell
// the house once per stage.
jest.mock('firebase-admin', () => ({
  firestore: {
    FieldValue: { serverTimestamp: () => '__now__' },
    Timestamp: { fromMillis: (ms: number) => ({ __ms: ms }) },
  },
}));

import type Stripe from 'stripe';
import { recordDisputeStage } from '../../webhooks/paymentDisputeRecord';

type Doc = Record<string, any>;

function fakeDb(docs: Record<string, Doc>) {
  const ref = (path: string) => ({
    path,
    set: async (data: Doc, opts?: { merge?: boolean }) => {
      docs[path] = opts?.merge ? { ...(docs[path] ?? {}), ...data } : data;
    },
  });
  return {
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
    runTransaction: async (fn: (txn: any) => Promise<any>) => {
      let wrote = false;
      return fn({
        get: async ({ path }: { path: string }) => {
          if (wrote) throw new Error('read after write in a transaction');
          return { exists: path in docs, data: () => docs[path] };
        },
        set: ({ path }: { path: string }, data: Doc, opts?: { merge?: boolean }) => {
          wrote = true;
          docs[path] = opts?.merge ? { ...(docs[path] ?? {}), ...data } : data;
        },
      });
    },
  } as any;
}

const dispute = (status: string, extra: Record<string, unknown> = {}) =>
  ({
    id: 'dp_1',
    amount: 80000,
    currency: 'usd',
    reason: 'fraudulent',
    status,
    evidence_details: { due_by: 1767225600 },
    ...extra,
  }) as unknown as Stripe.Dispute;

const payment = {
  chargeId: 'ch_1',
  paymentIntentId: 'pi_1',
  houseId: 'house_1',
  method: 'card',
  takenCents: 79400,
};

describe('recordDisputeStage', () => {
  it("writes the record and says the stage's notice is due", async () => {
    const docs: Record<string, Doc> = {};

    expect(
      await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback'),
    ).toBe(true);

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      disputeId: 'dp_1',
      chargeId: 'ch_1',
      paymentIntentId: 'pi_1',
      houseId: 'house_1',
      amountCents: 80000,
      takenCents: 79400,
      reason: 'fraudulent',
      method: 'card',
      status: 'needs_response',
      dueBy: { __ms: 1767225600000 },
      noticesSent: ['chargeback'],
      createdAt: '__now__',
    });
    expect(docs['payments/pi_1']).toMatchObject({ disputed: true });
  });

  it("says a stage's notice is due only once", async () => {
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs);
    await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback');

    expect(await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback')).toBe(
      false,
    );
    expect(docs['paymentDisputes/dp_1'].noticesSent).toEqual(['chargeback']);
  });

  it('keeps createdAt from the first write', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        createdAt: 'first',
        noticesSent: ['inquiry'],
        status: 'warning_needs_response',
      },
    };

    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback');

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      createdAt: 'first',
      noticesSent: ['inquiry', 'chargeback'],
      status: 'needs_response',
    });
  });

  it("never moves a closed dispute's status back to open (late redelivery)", async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        createdAt: 'first',
        noticesSent: ['chargeback', 'won'],
        status: 'won',
        closedAt: 'then',
      },
    };

    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback');

    expect(docs['paymentDisputes/dp_1']).toMatchObject({ status: 'won', closedAt: 'then' });
  });

  it('stamps closedAt when the dispute closes', async () => {
    const docs: Record<string, Doc> = {};

    await recordDisputeStage(fakeDb(docs), dispute('lost'), payment, 'lost');

    expect(docs['paymentDisputes/dp_1']).toMatchObject({ status: 'lost', closedAt: '__now__' });
  });

  it('records a stage with no notice (a closed inquiry)', async () => {
    const docs: Record<string, Doc> = {};

    expect(await recordDisputeStage(fakeDb(docs), dispute('warning_closed'), payment, null)).toBe(
      false,
    );

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      status: 'warning_closed',
      noticesSent: [],
    });
  });

  it("does not follow a final bank reversal with a 'lost' notice", async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': { createdAt: 'first', noticesSent: ['achFinal'], status: 'lost' },
    };

    expect(
      await recordDisputeStage(
        fakeDb(docs),
        dispute('lost'),
        { ...payment, method: 'us_bank_account' },
        'lost',
      ),
    ).toBe(false);
  });

  it('writes no payments stub when the charge had no PaymentIntent', async () => {
    const docs: Record<string, Doc> = {};

    await recordDisputeStage(
      fakeDb(docs),
      dispute('needs_response'),
      { ...payment, paymentIntentId: null },
      'chargeback',
    );

    expect(Object.keys(docs)).toEqual(['paymentDisputes/dp_1']);
  });

  it('records no deadline when Stripe gave none', async () => {
    const docs: Record<string, Doc> = {};

    await recordDisputeStage(
      fakeDb(docs),
      dispute('lost', { evidence_details: null }),
      payment,
      'lost',
    );

    expect(docs['paymentDisputes/dp_1'].dueBy).toBeNull();
  });
});
