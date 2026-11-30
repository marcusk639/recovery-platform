// paymentDisputes/{disputeId}: the platform's record of a dispute (server-only;
// not `disputes`, the house activity-dispute model). A stage counts as told only
// once its push has gone (markNoticeSent), so a crash repeats it, never loses it.
let mockClock = 1_000_000;
jest.mock('firebase-admin', () => ({
  firestore: {
    FieldValue: {
      serverTimestamp: () => '__now__',
      arrayUnion: (...v: unknown[]) => ({ __arrayUnion: v }),
    },
    Timestamp: {
      fromMillis: (ms: number) => ({ __ms: ms, toMillis: () => ms }),
    },
  },
}));

import type Stripe from 'stripe';
import {
  markNoticeSent,
  recordDisputeStage,
  releaseNoticeClaim,
  storedDisputeStatus,
} from '../../webhooks/paymentDisputeRecord';

type Doc = Record<string, any>;

const merge = (target: Doc | undefined, data: Doc): Doc => {
  const out = { ...(target ?? {}) };
  for (const [k, v] of Object.entries(data)) {
    out[k] =
      v && typeof v === 'object' && '__arrayUnion' in v
        ? [...new Set([...(out[k] ?? []), ...v.__arrayUnion])]
        : v;
  }
  return out;
};

// Plain writes are allowed only where the module is meant to make them
// (markNoticeSent); every other write must go through the transaction.
function fakeDb(docs: Record<string, Doc>, { plainWrites = false } = {}) {
  const ref = (path: string) => ({
    path,
    get: async () => ({ exists: path in docs, data: () => docs[path] }),
    set: async (data: Doc) => {
      if (!plainWrites) throw new Error(`write outside the transaction: ${path}`);
      docs[path] = merge(docs[path], data);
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
        set: ({ path }: { path: string }, data: Doc) => {
          wrote = true;
          docs[path] = merge(docs[path], data);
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
  isRent: true,
};

beforeEach(() => {
  jest.spyOn(Date, 'now').mockImplementation(() => mockClock);
});

describe('recordDisputeStage', () => {
  it('writes the record and marks the payment disputed, both in the transaction', async () => {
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
      createdAt: '__now__',
    });
    expect(docs['payments/pi_1']).toMatchObject({ disputed: true });
  });

  it('claims a stage, so a second event at the same time does not send it too', async () => {
    // Two different events (say a won close and a late funds_withdrawn that
    // reads 'won') can both reach the notice; the claim is taken in the
    // record's transaction, so only one of them sends.
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs, { plainWrites: true });

    expect(await recordDisputeStage(db, dispute('won'), payment, 'won')).toBe(true);
    expect(await recordDisputeStage(db, dispute('won'), payment, 'won')).toBe(false);
  });

  it('claims lost the same way, on a record already closed', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': { status: 'lost', noticesSent: [] },
    };
    const db = fakeDb(docs, { plainWrites: true });
    expect(await recordDisputeStage(db, dispute('lost'), payment, 'lost')).toBe(true);
    expect(await recordDisputeStage(db, dispute('lost'), payment, 'lost')).toBe(false);
  });

  it('a released claim (push not delivered) lets the retry send it', async () => {
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs, { plainWrites: true });
    await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback');

    await releaseNoticeClaim(db, 'dp_1', 'chargeback');

    expect(await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback')).toBe(
      true,
    );
  });

  it('a claim left by a crash expires, so the stage is sent again rather than lost', async () => {
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs, { plainWrites: true });
    await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback');

    mockClock += 11 * 60 * 1000;

    expect(await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback')).toBe(
      true,
    );
  });

  it('keeps a stage due until its push is marked sent, then never again', async () => {
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs, { plainWrites: true });
    await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback');
    await releaseNoticeClaim(db, 'dp_1', 'chargeback');

    expect(await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback')).toBe(
      true,
    );
    await markNoticeSent(db, 'dp_1', 'chargeback');
    mockClock += 11 * 60 * 1000;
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

    expect(
      await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback'),
    ).toBe(true);

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      createdAt: 'first',
      noticesSent: ['inquiry'],
      status: 'needs_response',
    });
  });

  it('never moves a closed dispute back to open, and tells nothing about the earlier stage', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        createdAt: 'first',
        noticesSent: ['won'],
        status: 'won',
        closedAt: 'then',
      },
    };

    expect(
      await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback'),
    ).toBe(false);

    expect(docs['paymentDisputes/dp_1']).toMatchObject({ status: 'won', closedAt: 'then' });
  });

  it('treats a prevented dispute as closed', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': { createdAt: 'first', noticesSent: [], status: 'prevented' },
    };

    await recordDisputeStage(fakeDb(docs), dispute('needs_response'), payment, 'chargeback');

    expect(docs['paymentDisputes/dp_1'].status).toBe('prevented');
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

    expect(docs['paymentDisputes/dp_1'].status).toBe('warning_closed');
  });

  it("does not follow a final bank reversal with a 'lost' notice", async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        createdAt: 'first',
        noticesSent: ['achFinal'],
        status: 'needs_response',
      },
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

  it('writes no payments doc for a charge that is not rent, or has no PaymentIntent', async () => {
    const notRent: Record<string, Doc> = {};
    await recordDisputeStage(
      fakeDb(notRent),
      dispute('needs_response'),
      { ...payment, isRent: false, houseId: null },
      'chargeback',
    );
    expect(Object.keys(notRent)).toEqual(['paymentDisputes/dp_1']);

    const noIntent: Record<string, Doc> = {};
    await recordDisputeStage(
      fakeDb(noIntent),
      dispute('needs_response'),
      { ...payment, paymentIntentId: null },
      'chargeback',
    );
    expect(Object.keys(noIntent)).toEqual(['paymentDisputes/dp_1']);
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

describe('storedDisputeStatus', () => {
  it("is the stored status, or null when there's no record", async () => {
    const docs: Record<string, Doc> = { 'paymentDisputes/dp_1': { status: 'won' } };
    expect(await storedDisputeStatus(fakeDb(docs), 'dp_1')).toBe('won');
    expect(await storedDisputeStatus(fakeDb(docs), 'dp_2')).toBeNull();
  });
});
