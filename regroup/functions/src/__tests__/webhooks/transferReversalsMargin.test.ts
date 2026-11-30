// Reversals for a charge that carries metadata.platformMarginCents (owner
// decision 2026-11-29): the house returns the refunded or disputed rent less
// only the platform margin on it, so it bears Stripe's processing cost and the
// platform comes out at zero. Charges without the metadata keep the net-share
// rule, covered in transferReversals.test.ts.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import {
  restoreTransferAfterWonDispute,
  reverseTransferForDispute,
  reverseTransfersForRefunds,
} from '../../webhooks/transferReversals';

const ctx = { eventId: 'evt_test', eventType: 'test', deployedLivemode: false };

interface Reversal {
  id: string;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
}

function fakeStripe(opts: {
  amount: number;
  fee: number;
  margin?: string;
  refunds?: Array<Record<string, unknown>>;
}) {
  const state = {
    charge: {
      id: 'ch_1',
      amount: opts.amount,
      application_fee_amount: opts.fee,
      transfer: 'tr_1',
      currency: 'usd',
      metadata: opts.margin === undefined ? {} : { platformMarginCents: opts.margin },
    },
    // A destination charge with application_fee_amount transfers the FULL
    // charge to the house; the fee is collected back separately.
    transfer: { id: 'tr_1', amount: opts.amount, amount_reversed: 0, destination: 'acct_house' },
    refunds: opts.refunds ?? [],
    reversals: [] as Reversal[],
    restores: [] as Array<Record<string, unknown>>,
  };
  const createReversal = jest.fn(
    async (_tr: string, params: { amount: number; metadata: Record<string, string> }) => {
      const r = {
        id: `trr_${state.reversals.length + 1}`,
        amount: params.amount,
        currency: 'usd',
        metadata: params.metadata,
      };
      state.reversals.push(r);
      state.transfer.amount_reversed += params.amount;
      return r;
    },
  );
  const stripe = {
    charges: { retrieve: jest.fn(async () => state.charge) },
    refunds: { list: jest.fn(async () => ({ data: state.refunds })) },
    transfers: {
      retrieve: jest.fn(async () => ({ ...state.transfer })),
      createReversal,
      listReversals: jest.fn(async () => ({ data: state.reversals })),
      create: jest.fn(async (p: Record<string, unknown>) => {
        state.restores.push(p);
        return { id: 'tr_restore', ...p };
      }),
      list: jest.fn(async (p: { transfer_group?: string }) => ({
        data: state.restores.filter((t) => t.transfer_group === p.transfer_group),
      })),
    },
  } as unknown as Stripe;
  return { stripe, state, createReversal };
}

const refund = (
  id: string,
  amount: number,
  created: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  amount,
  created,
  status: 'succeeded',
  transfer_reversal: null,
  ...extra,
});

const totalReversed = (s: { reversals: Reversal[] }) =>
  s.reversals.reduce((t, r) => t + r.amount, 0);

// $1,000 card rent: fee 3680 = margin 750 + Stripe 2930.
const CARD = { amount: 100000, fee: 3680, margin: '750' };

describe('refunds on a charge with a recorded margin', () => {
  it('a full refund takes the rent less the margin from the house', async () => {
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 100000, 1)] });

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.createReversal).toHaveBeenCalledWith(
      'tr_1',
      expect.objectContaining({
        amount: 99250,
        metadata: expect.objectContaining({ refundId: 're_1' }),
      }),
      { idempotencyKey: 'refund-reversal-re_1' },
    );
  });

  it('partial refunds, one event each, sum exactly to the charge less the margin', async () => {
    const f = fakeStripe({ amount: 1000, fee: 30, margin: '5' });
    for (let i = 1; i <= 10; i++) {
      f.state.refunds.unshift(refund(`re_${i}`, 100, i)); // Stripe lists newest first
      await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    }
    expect(f.state.reversals).toHaveLength(10);
    expect(totalReversed(f.state)).toBe(995);
  });

  it('a replay of every event reverses nothing more', async () => {
    const f = fakeStripe({
      ...CARD,
      refunds: [refund('re_2', 30000, 2), refund('re_1', 20000, 1)],
    });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    const after = totalReversed(f.state);

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.createReversal).toHaveBeenCalledTimes(2);
    expect(after).toBe(49625); // 50000 less 375 margin
  });

  it('a refund that settles after a later one still gets its share, and the total is exact', async () => {
    const f = fakeStripe({
      amount: 1000,
      fee: 30,
      margin: '5',
      refunds: [refund('re_b', 500, 2), refund('re_a', 500, 1, { status: 'pending' })],
    });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    f.state.refunds[1] = refund('re_a', 500, 1);
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.state.reversals.map((r) => r.metadata.refundId)).toEqual(['re_b', 're_a']);
    expect(totalReversed(f.state)).toBe(995);
  });

  it('ignores a refund whose reversal Stripe already made (reverse_transfer)', async () => {
    const f = fakeStripe({
      ...CARD,
      refunds: [refund('re_2', 10000, 2), refund('re_1', 10000, 1, { transfer_reversal: 'trr_x' })],
    });

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.createReversal).toHaveBeenCalledTimes(1);
    expect(totalReversed(f.state)).toBe(9925);
  });

  it('does not let a failed refund lower what later refunds take', async () => {
    // re_1's reversal stays on Stripe after the refund failed; it is not
    // counted against re_2.
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 10000, 1)] });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    f.state.refunds = [refund('re_2', 10000, 2), refund('re_1', 10000, 1, { status: 'failed' })];

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.state.reversals[1]).toMatchObject({ amount: 9925, metadata: { refundId: 're_2' } });
  });

  it('warns, with ids only, about a reversal whose refund is no longer succeeded', async () => {
    // The reversal stays: undoing it is a manual step (refunds runbook). The
    // log is what tells someone to take it.
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 10000, 1)] });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    f.state.refunds = [refund('re_1', 10000, 1, { status: 'failed' })];
    (logger.warn as jest.Mock).mockClear();

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('no longer succeeded'),
      { chargeId: 'ch_1', refundId: 're_1', reversalId: 'trr_1' },
    );
  });

  it('never reverses more than is left on the transfer', async () => {
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 100000, 1)] });
    f.state.transfer.amount_reversed = 95000;

    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.state.reversals[0].amount).toBe(5000);
  });
});

describe('disputes on a charge with a recorded margin', () => {
  const dispute = (status: string, amount = 100000) =>
    ({ id: 'dp_1', charge: 'ch_1', amount, status }) as unknown as Stripe.Dispute;

  it('takes the disputed rent less the margin, and returns exactly that on a win', async () => {
    const f = fakeStripe(CARD);

    await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx);
    await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx);

    expect(f.state.reversals[0]).toMatchObject({ amount: 99250, metadata: { disputeId: 'dp_1' } });
    expect(f.state.restores[0]).toMatchObject({ amount: 99250, destination: 'acct_house' });
  });

  it('reports what the won-dispute payback returned, also on a replay', async () => {
    const f = fakeStripe(CARD);
    await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx);

    expect(await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx)).toBe(99250);
    expect(await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx)).toBe(99250);
    expect(f.state.restores).toHaveLength(1);
  });

  it('reports 0 when nothing could be paid back (no reversal, or no destination)', async () => {
    const none = fakeStripe(CARD);
    expect(await restoreTransferAfterWonDispute(none.stripe, dispute('won'), ctx)).toBe(0);

    const f = fakeStripe(CARD);
    await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx);
    (f.state.transfer as { destination: string | null }).destination = null;
    expect(await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx)).toBe(0);
    expect(f.state.restores).toHaveLength(0);
  });

  it('a full refund and a lost chargeback on one charge take up to the whole transfer, never more', async () => {
    // Intended (coordinator decision 2026-11-29): the platform paid the rent
    // out twice, so the second path takes what the first left, margin
    // included, and the transfer is the cap.
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 100000, 1)] });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    await reverseTransferForDispute(f.stripe, dispute('lost'), ctx);

    expect(f.state.reversals.map((r) => r.amount)).toEqual([99250, 750]);
    expect(totalReversed(f.state)).toBe(f.state.transfer.amount);
  });

  it('a refund then a dispute on the same charge never take more than the transfer', async () => {
    const f = fakeStripe({ ...CARD, refunds: [refund('re_1', 60000, 1)] });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    await reverseTransferForDispute(f.stripe, dispute('needs_response', 40000), ctx);

    expect(f.state.reversals.map((r) => r.amount)).toEqual([59550, 39700]);
    expect(totalReversed(f.state)).toBeLessThanOrEqual(f.state.transfer.amount);
  });
});
