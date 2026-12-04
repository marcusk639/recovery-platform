// Owed paybacks, fresh review of 8b45d758: a payback paid between an event's
// reads and its offset (H1), a cached ambiguous answer replayed under the same
// key (M1), a key reused with other parameters (M2).
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(jest.fn(), {
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      serverTimestamp: () => '__ts__',
    },
  }),
}));

import type Stripe from 'stripe';
import { owedLedgerIn, type OwedLedger } from '../../webhooks/refundPayback';
import { attemptPayback } from '../../webhooks/refundPaybackPay';
import { readPayback } from '../../webhooks/refundPaybackOwed';
import { reverseTransferForDispute } from '../../webhooks/transferReversals';
import { ctx, fakeDb, fakeStripe } from './refundFailureFakes';

type Docs = Record<string, Record<string, any>>;

function owedAfterFailure() {
  const f = fakeStripe();
  f.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
  f.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
  const docs: Docs = {
    'refundPaybacks/re_1': {
      refundId: 're_1',
      chargeId: 'ch_1',
      status: 'owed',
      amountCents: 99250,
      offsets: {},
      wanted: {},
      transferId: 'tr_1',
      stripeReversalId: null,
      destination: 'acct_house',
      currency: 'usd',
      idempotencyKey: 'refund-payback-re_1',
      sending: null,
      refusals: 0,
      owedSinceMs: Date.now(),
    },
  };
  return { ...f, docs, db: fakeDb(docs) };
}

const dispute = { id: 'dp_1', charge: 'ch_1', amount: 100000, status: 'needs_response' };

it('H1: a payback paid before the event lists transfers is reversed from, never offset', async () => {
  const t = owedAfterFailure();
  const real = owedLedgerIn(t.db);
  // The hourly retry pays it just after the event read the ledger.
  const racing: OwedLedger = {
    ...real,
    forCharge: async (chargeId) => {
      const seen = await real.forCharge(chargeId);
      await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);
      return seen;
    },
  };

  await reverseTransferForDispute(t.stripe, dispute as unknown as Stripe.Dispute, ctx, racing);

  const all = Object.values(t.state.reversals).flat();
  expect(all.filter((r) => r.metadata.disputeId === 'dp_1').reduce((s, r) => s + r.amount, 0)).toBe(
    99250,
  );
  expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({});
});

it('H1: a payback paid just before the offset fails the event, so its redelivery reverses from it', async () => {
  const t = owedAfterFailure();
  const real = owedLedgerIn(t.db);
  const racing: OwedLedger = {
    ...real,
    settle: async (...a) => {
      await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);
      return real.settle(...a);
    },
  };
  const d = dispute as unknown as Stripe.Dispute;

  await expect(reverseTransferForDispute(t.stripe, d, ctx, racing)).rejects.toThrow(
    /paid meanwhile/,
  );
  await reverseTransferForDispute(t.stripe, d, ctx, real);

  const all = Object.values(t.state.reversals).flat();
  expect(all.filter((r) => r.metadata.disputeId === 'dp_1').reduce((s, r) => s + r.amount, 0)).toBe(
    99250,
  );
});

it('M1: an ambiguous answer replayed under the same key moves to a new key once the transfer is not found', async () => {
  const t = owedAfterFailure();
  const cached500 = Object.assign(new Error('api'), { type: 'StripeAPIError', statusCode: 500 });
  const keys: string[] = [];
  t.stripe.transfers.create.mockImplementation(async (_p: any, o?: { idempotencyKey?: string }) => {
    keys.push(o?.idempotencyKey ?? '');
    throw cached500; // Stripe replays the cached 500 for the same key
  });
  let now = Date.now();
  for (let i = 0; i < 3; i += 1) {
    await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!, now);
    now += 6 * 60 * 1000;
  }
  // The same key once more (it may still answer), then a new one.
  expect(keys).toEqual([
    'refund-payback-re_1',
    'refund-payback-re_1',
    'refund-payback-re_1-99250-0-1',
  ]);
});

it('M2: a key reused with other parameters counts as a refusal, so the next try moves on', async () => {
  const t = owedAfterFailure();
  const keyMismatch = Object.assign(
    new Error('Keys for idempotent requests can only be used with the same parameters'),
    {
      type: 'StripeIdempotencyError',
      statusCode: 400,
      code: 'idempotency_error',
    },
  );
  const keys: string[] = [];
  t.stripe.transfers.create.mockImplementation(async (_p: any, o?: { idempotencyKey?: string }) => {
    keys.push(o?.idempotencyKey ?? '');
    if (keys.length === 1) throw keyMismatch;
    return {
      id: 'tr_pb',
      amount: 99250,
      amount_reversed: 0,
      destination: 'acct_house',
      currency: 'usd',
    };
  });

  await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);
  // The claim stays until a lookup has settled it (the first request may have run).
  expect(t.docs['refundPaybacks/re_1'].sending).not.toBeNull();
  await attemptPayback(
    t.stripe,
    t.db,
    (await readPayback(t.db, 're_1'))!,
    Date.now() + 6 * 60 * 1000,
  );

  expect(keys).toEqual(['refund-payback-re_1', 'refund-payback-re_1-99250-1']);
  expect(t.docs['refundPaybacks/re_1'].status).toBe('paid');
});

it('a 500 whose transfer did go through: the lookup (transfers.list by group, every page) finds it, no new key', async () => {
  const t = owedAfterFailure();
  const create = t.stripe.transfers.create.getMockImplementation()!;
  const keys: string[] = [];
  t.stripe.transfers.create.mockImplementation(async (p: any, o?: { idempotencyKey?: string }) => {
    keys.push(o?.idempotencyKey ?? '');
    await (create as any)(p, o); // Stripe made it...
    throw Object.assign(new Error('api'), { type: 'StripeAPIError', statusCode: 500 }); // ...and answered 500
  });
  // The group holds 100 other transfers first: the payback is on the second page.
  const list = t.stripe.transfers.list.getMockImplementation()!;
  const filler = Array.from({ length: 100 }, (_, i) => ({
    id: `tr_other${i}`,
    amount: 1,
    metadata: {},
  }));
  t.stripe.transfers.list.mockImplementation(async (p: any) => {
    const all = [...filler, ...(await (list as any)(p)).data];
    const from = p.starting_after ? all.findIndex((x) => x.id === p.starting_after) + 1 : 0;
    return { data: all.slice(from, from + 100), has_more: from + 100 < all.length };
  });

  await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);
  await attemptPayback(
    t.stripe,
    t.db,
    (await readPayback(t.db, 're_1'))!,
    Date.now() + 6 * 60 * 1000,
  );

  expect(keys).toEqual(['refund-payback-re_1']);
  expect(t.docs['refundPaybacks/re_1'].status).toBe('paid');
  // A strongly consistent list by transfer group, never the Search API.
  for (const [params] of t.stripe.transfers.list.mock.calls) {
    expect(params).toMatchObject({ transfer_group: 'refund-payback-ch_1' });
  }
  expect((t.stripe.transfers as any).search).toBeUndefined();
});
