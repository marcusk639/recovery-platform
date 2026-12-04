// The dispute record carries where its evidence stands (evidenceState), so the
// hourly evidence job finds the disputes Regroup answers.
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
  return {
    collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }),
    runTransaction: async (fn: (txn: any) => Promise<any>) =>
      fn({
        get: async ({ path }: { path: string }) => ({
          exists: path in docs,
          data: () => docs[path],
        }),
        set: ({ path }: { path: string }, data: Doc) => {
          docs[path] = { ...(docs[path] ?? {}), ...data };
        },
      }),
  } as any;
}

const dispute = (status: string) =>
  ({
    id: 'dp_1',
    amount: 80000,
    currency: 'usd',
    reason: 'fraudulent',
    status,
  }) as unknown as Stripe.Dispute;
const payment = (extra: Record<string, unknown> = {}) => ({
  chargeId: 'ch_1',
  paymentIntentId: null,
  houseId: 'house_1',
  method: 'card',
  takenCents: 0,
  isRent: true,
  ...extra,
});

describe('recordDisputeStage: evidenceState', () => {
  it('marks a card chargeback pending, so the evidence job answers it', async () => {
    const docs: Record<string, Doc> = {};
    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
    expect(docs['paymentDisputes/dp_1'].evidenceWindowStartAt).toBe('__now__');
  });

  it('marks an ACH reversal not contestable, and a subscription-invoice dispute manual', async () => {
    const ach: Record<string, Doc> = {};
    await recordDisputeStage(
      fakeDb(ach),
      dispute('needs_response'),
      payment({ method: 'us_bank_account' }),
      'achFinal',
    );
    expect(ach['paymentDisputes/dp_1'].evidenceState).toBe('notContestable');

    const invoice: Record<string, Doc> = {};
    await recordDisputeStage(
      fakeDb(invoice),
      dispute('needs_response'),
      payment({ isRent: false, houseId: null }),
      null,
    );
    expect(invoice['paymentDisputes/dp_1'].evidenceState).toBe('manual');
  });

  it('records whether the payment is rent, which the evidence job checks before sending anything', async () => {
    const rent: Record<string, Doc> = {};
    await recordDisputeStage(fakeDb(rent), dispute('needs_response'), payment(), 'chargeback');
    expect(rent['paymentDisputes/dp_1'].isRent).toBe(true);

    const invoice: Record<string, Doc> = {};
    await recordDisputeStage(
      fakeDb(invoice),
      dispute('needs_response'),
      payment({ isRent: false, houseId: null }),
      null,
    );
    expect(invoice['paymentDisputes/dp_1'].isRent).toBe(false);
  });

  it('a subscription-invoice inquiry that escalates stays manual, whatever was stored', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': { status: 'warning_needs_response', evidenceState: 'closed' },
    };
    await recordDisputeStage(
      fakeDb(docs),
      dispute('needs_response'),
      payment({ isRent: false, houseId: null }),
      null,
    );
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('manual');
  });

  it('keeps a submitted dispute submitted on a later event', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'needs_response',
        evidenceState: 'submitted',
        noticesSent: [],
      },
    };
    await recordDisputeStage(fakeDb(docs), dispute('under_review'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('submitted');
  });

  it('reopens an answered inquiry when it escalates to a chargeback', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'warning_under_review',
        evidenceState: 'submitted',
        noticesSent: [],
      },
    };
    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
  });

  it('gives an escalated inquiry a fresh window and fresh staging (it needs a new response)', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'warning_under_review',
        evidenceState: 'submitted',
        evidenceStagedAt: 'then',
        evidenceWindowStartAt: 'then',
        noticesSent: [],
      },
    };
    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceWindowStartAt: '__now__',
      evidenceStagedAt: null,
    });
  });

  it('gives a pending inquiry that escalates a fresh window and fresh staging (the chargeback needs its own answer)', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'warning_needs_response',
        evidenceState: 'pending',
        evidenceWindowStartAt: 'then',
        evidenceStagedAt: 'staged',
        noticesSent: ['inquiry'],
      },
    };
    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceState: 'pending',
      evidenceWindowStartAt: '__now__',
      evidenceStagedAt: null,
    });
  });

  it('keeps the window of a dispute already pending', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'needs_response',
        evidenceState: 'pending',
        evidenceWindowStartAt: 'then',
        noticesSent: [],
      },
    };
    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment(), 'chargeback');
    expect(docs['paymentDisputes/dp_1'].evidenceWindowStartAt).toBe('then');
  });
});
