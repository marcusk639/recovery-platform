// Owed paybacks against what can happen around them (review of 90af3dd9):
// an offset while the payback is being sent (H1), an offset already counted
// (M1), a share split across owed paybacks by a run that died (M2), a key
// whose amount offsets changed (M3), and a reversal that lands after the
// failure was recorded (M4).
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('firebase-functions', () => ({ logger: mockLogger }));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(jest.fn(), {
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      serverTimestamp: () => '__ts__',
    },
  }),
}));

import type Stripe from 'stripe';
import { owedLedgerIn, takeShortfall, type OwedLedger } from '../../webhooks/refundPayback';
import { attemptPayback } from '../../webhooks/refundPaybackPay';
import { readPayback } from '../../webhooks/refundPaybackOwed';
import {
  reverseTransferForDispute,
  reverseTransfersForRefunds,
} from '../../webhooks/transferReversals';
import { ctx, fakeDb, fakeStripe } from './refundFailureFakes';

type Docs = Record<string, Record<string, any>>;

const owedDoc = (refundId: string, amountCents: number, extra: Record<string, unknown> = {}) => ({
  refundId,
  chargeId: 'ch_1',
  status: 'owed',
  amountCents,
  offsets: {},
  wanted: {},
  transferId: 'tr_1',
  stripeReversalId: null,
  destination: 'acct_house',
  currency: 'usd',
  idempotencyKey: `refund-payback-${refundId}`,
  sending: null,
  owedSinceMs: Date.now(),
  ...extra,
});

/** A $1,000 refund reversed 99250 that failed; its payback is owed. */
function owedAfterFailure(extra: Record<string, unknown> = {}) {
  const f = fakeStripe();
  f.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
  f.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
  const docs: Docs = { 'refundPaybacks/re_1': owedDoc('re_1', 99250, extra) };
  return { ...f, docs, db: fakeDb(docs) };
}

const dispute = { id: 'dp_1', charge: 'ch_1', amount: 100000, status: 'needs_response' };

describe('owed paybacks around other events', () => {
  it('H1: no offset is taken while the payback is being sent; the event fails for a retry', async () => {
    const t = owedAfterFailure({ sending: { cents: 99250, atMs: Date.now() } });

    await expect(
      reverseTransferForDispute(
        t.stripe,
        dispute as unknown as Stripe.Dispute,
        ctx,
        owedLedgerIn(t.db),
      ),
    ).rejects.toThrow(/being sent/);
    expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({});
  });

  it('H1: a payback claimed by another run is left to it', async () => {
    const t = owedAfterFailure({ sending: { cents: 99250, atMs: Date.now() } });
    const record = (await readPayback(t.db, 're_1'))!;

    expect(await attemptPayback(t.stripe, t.db, record)).toEqual({ cents: 99250, paid: false });
    expect(t.stripe.transfers.create).not.toHaveBeenCalled();
  });

  it('M1: an offset the caller already counted is not counted again', async () => {
    const t = owedAfterFailure({ offsets: { 'refund:re_2': 20000 } });
    const ledger: OwedLedger = {
      ...owedLedgerIn(t.db),
      settle: jest.fn(owedLedgerIn(t.db).settle),
    };
    const owed = await ledger.forCharge('ch_1');

    const taken = await takeShortfall(t.stripe, { paybacks: [], owed, ledger }, 18950, {
      reason: 'refund',
      id: 're_2',
      chargeId: 'ch_1',
    });

    expect(taken).toBe(0);
    expect(ledger.settle).not.toHaveBeenCalled();
  });

  it('M2: a share split across owed paybacks by a run that died is completed by the next', async () => {
    const t = owedAfterFailure();
    // The transfer holds nothing more: a second failed refund took the rest.
    t.state.refunds.push({ id: 're_0', amount: 1000, status: 'failed', created: 0 });
    t.reverse('tr_1', 750, { reason: 'refund', refundId: 're_0', chargeId: 'ch_1' });
    t.docs['refundPaybacks/re_0'] = owedDoc('re_0', 750);
    // re_0's payback first, so the share needs both (750, then 38950).
    const p1 = t.docs['refundPaybacks/re_1'];
    delete t.docs['refundPaybacks/re_1'];
    t.docs['refundPaybacks/re_1'] = p1;
    t.state.refunds.push({ id: 're_2', amount: 40000, status: 'succeeded', created: 2 });
    const real = owedLedgerIn(t.db);
    let calls = 0;
    const dying: OwedLedger = {
      ...real,
      settle: async (...a) => {
        calls += 1;
        if (calls === 2) throw new Error('instance died');
        return real.settle(...a);
      },
    };

    await expect(reverseTransfersForRefunds(t.stripe, 'ch_1', ctx, dying)).rejects.toThrow('died');
    await reverseTransfersForRefunds(t.stripe, 'ch_1', ctx, real);
    await reverseTransfersForRefunds(t.stripe, 'ch_1', ctx, real);

    const offsets = [t.docs['refundPaybacks/re_0'], t.docs['refundPaybacks/re_1']].map(
      (d) => d.offsets['refund:re_2'] ?? 0,
    );
    // The share of $400: 39700, from the two owed paybacks together.
    expect(offsets.reduce((a, b) => a + b, 0)).toBe(39700);
  });

  it('M3: after an offset lowers it, the payback is sent under a key for the new amount', async () => {
    const t = owedAfterFailure();
    await reverseTransferForDispute(
      t.stripe,
      dispute as unknown as Stripe.Dispute,
      ctx,
      owedLedgerIn(t.db),
    );

    await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);

    expect(t.state.created).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({ amount: 750 }),
        key: 'refund-payback-re_1-750-0',
      }),
    ]);
  });

  it('M4: a reversal that lands after the failure was recorded at 0 is paid back', async () => {
    const f = fakeStripe();
    f.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
    const docs: Docs = { 'refundPaybacks/re_1': owedDoc('re_1', 0) };
    const db = fakeDb(docs);
    f.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });

    expect(await attemptPayback(f.stripe, db, (await readPayback(db, 're_1'))!)).toEqual({
      cents: 99250,
      paid: true,
    });
    expect(docs['refundPaybacks/re_1']).toMatchObject({ status: 'paid', amountCents: 99250 });
  });

  it('M4: one still at 0 after a day is closed with nothing paid', async () => {
    const f = fakeStripe();
    f.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
    const docs: Docs = { 'refundPaybacks/re_1': owedDoc('re_1', 0, { owedSinceMs: 0 }) };
    const db = fakeDb(docs);

    expect(await attemptPayback(f.stripe, db, (await readPayback(db, 're_1'))!)).toEqual({
      cents: 0,
      paid: true,
    });
    expect(f.stripe.transfers.create).not.toHaveBeenCalled();
  });

  it('N1: a transfer whose answer was lost keeps the claim: no offset until it is settled', async () => {
    const t = owedAfterFailure();
    const create = t.stripe.transfers.create.getMockImplementation()!;
    t.stripe.transfers.create.mockImplementationOnce(async (...a: any[]) => {
      await (create as any)(...a);
      throw Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' });
    });
    const record = (await readPayback(t.db, 're_1'))!;
    expect(await attemptPayback(t.stripe, t.db, record)).toEqual({ cents: 99250, paid: false });

    // The claim stays: no offset may be taken from money that may have gone.
    expect(t.docs['refundPaybacks/re_1'].sending).toMatchObject({ cents: 99250 });
    await expect(
      owedLedgerIn(t.db).settle('re_1', { reason: 'dispute', id: 'dp_9', chargeId: 'ch_1' }, 100),
    ).rejects.toThrow(/being sent/);
    // A dispute finds the transfer itself and reverses its share from it instead.
    await reverseTransferForDispute(
      t.stripe,
      dispute as unknown as Stripe.Dispute,
      ctx,
      owedLedgerIn(t.db),
    );
    expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({});
    const pb = Object.keys(t.state.reversals).find((id) => id !== 'tr_1')!;
    expect(t.state.reversals[pb].map((r) => r.amount)).toEqual([98500]);

    // The next try (after the claim's 5 minutes) finds the transfer and records it paid.
    const later = Date.now() + 6 * 60 * 1000;
    expect(await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!, later)).toEqual(
      {
        cents: 99250,
        paid: true,
      },
    );
    expect(t.state.created).toHaveLength(1);
    expect(t.docs['refundPaybacks/re_1'].sending).toBeNull();
  });

  it('M3: after a definite refusal the next try uses a new key; after an ambiguous error, the same', async () => {
    const t = owedAfterFailure();
    const refused = Object.assign(new Error('insufficient funds'), {
      type: 'StripeInvalidRequestError',
      statusCode: 400,
      code: 'balance_insufficient',
    });
    const serverError = Object.assign(new Error('api'), {
      type: 'StripeAPIError',
      statusCode: 500,
    });
    const keys: string[] = [];
    t.stripe.transfers.create.mockImplementation(
      async (_p: any, o?: { idempotencyKey?: string }) => {
        keys.push(o?.idempotencyKey ?? '');
        throw keys.length === 3 ? serverError : refused;
      },
    );
    let now = Date.now();
    for (let i = 0; i < 4; i += 1) {
      await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!, now);
      now += 6 * 60 * 1000; // past an ambiguous error's claim
    }
    expect(keys).toEqual([
      'refund-payback-re_1',
      'refund-payback-re_1-99250-1',
      'refund-payback-re_1-99250-2',
      'refund-payback-re_1-99250-2',
    ]);
  });

  it('N4: a payback found made for more than is now due is logged at error', async () => {
    const t = owedAfterFailure({ offsets: { 'dispute:dp_1': 98500 } });
    await t.stripe.transfers.create({
      amount: 99250,
      currency: 'usd',
      destination: 'acct_house',
      transfer_group: 'refund-payback-ch_1',
      metadata: { reason: 'refund_failed', refundId: 're_1', chargeId: 'ch_1' },
    });

    await attemptPayback(t.stripe, t.db, (await readPayback(t.db, 're_1'))!);

    expect(mockLogger.error).toHaveBeenCalledWith(
      'refundPayback: paid back more than was still due',
      expect.objectContaining({ refundId: 're_1', paid: 99250, due: 750 }),
    );
  });
});
