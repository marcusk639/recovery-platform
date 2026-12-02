// After a failed refund is paid back to the house (refundPayback.ts), its
// reversal is still on the charge's transfer. A refund made again on the same
// charge must still take the house's whole share, so what the transfer no
// longer holds is reversed from the payback, and the running totals count it.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { reverseTransfersForRefunds } from '../../webhooks/transferReversals';
import { ctx, fakeStripe } from './refundFailureFakes';

/** A $1,000 refund that failed after its 99250 reversal, paid back. */
function failedAndPaidBack() {
  const f = fakeStripe();
  f.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
  f.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
  f.state.transfers.tr_pb = {
    id: 'tr_pb',
    amount: 99250,
    amount_reversed: 0,
    destination: 'acct_house',
    currency: 'usd',
    transfer_group: 'refund-payback-ch_1',
    metadata: { reason: 'refund_failed', refundId: 're_1', chargeId: 'ch_1' },
  };
  return f;
}

describe('a refund made again after a failed one was paid back', () => {
  it('takes the whole 99250: 750 left on the transfer, the rest from the payback', async () => {
    const f = failedAndPaidBack();
    f.state.refunds.push({ id: 're_2', amount: 100000, status: 'succeeded', created: 2 });

    expect(await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx)).toBe(1);

    expect(f.state.transfers.tr_1.amount_reversed).toBe(100000);
    expect(f.state.reversals.tr_pb).toEqual([
      {
        id: expect.any(String),
        amount: 98500,
        metadata: {
          reason: 'refund',
          refundId: 're_2',
          chargeId: 'ch_1',
          fromPayback: 'true',
          wantedCents: '99250',
        },
      },
    ]);
    expect(f.stripe.transfers.createReversal).toHaveBeenCalledWith('tr_pb', expect.anything(), {
      idempotencyKey: 'refund-reversal-re_2-tr_pb',
    });
  });

  it('counts the payback reversal in the running total, so a later event reverses nothing more', async () => {
    const f = failedAndPaidBack();
    f.state.refunds.push({ id: 're_2', amount: 40000, status: 'succeeded', created: 2 });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    f.state.refunds.push({ id: 're_3', amount: 60000, status: 'succeeded', created: 3 });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    const all = [...(f.state.reversals.tr_1 ?? []), ...(f.state.reversals.tr_pb ?? [])];
    const byRefund = (id: string) =>
      all.filter((r) => r.metadata.refundId === id).reduce((s, r) => s + r.amount, 0);
    // The share of 40000, then of 100000 less that: 99250 in all.
    expect(byRefund('re_2')).toBe(39700);
    expect(byRefund('re_3')).toBe(59550);
  });

  it('a retry after the payback part failed completes it, never the transfer part twice', async () => {
    const f = failedAndPaidBack();
    f.state.refunds.push({ id: 're_2', amount: 100000, status: 'succeeded', created: 2 });
    const real = f.stripe.transfers.createReversal.getMockImplementation()!;
    f.stripe.transfers.createReversal.mockImplementation(async (id: string, p: any) => {
      if (id === 'tr_pb') throw Object.assign(new Error('api'), { type: 'StripeAPIError' });
      return real(id, p);
    });
    await expect(reverseTransfersForRefunds(f.stripe, 'ch_1', ctx)).rejects.toThrow('api');
    expect(f.state.transfers.tr_1.amount_reversed).toBe(100000);

    f.stripe.transfers.createReversal.mockImplementation(real);
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);

    expect(f.state.reversals.tr_1.filter((r) => r.metadata.refundId === 're_2')).toHaveLength(1);
    expect(f.state.reversals.tr_pb.map((r) => r.amount)).toEqual([98500]);
  });

  it('a charge with no failed refund never looks for paybacks', async () => {
    const f = fakeStripe();
    f.state.refunds.push({ id: 're_1', amount: 100000, status: 'succeeded', created: 1 });
    await reverseTransfersForRefunds(f.stripe, 'ch_1', ctx);
    expect(f.stripe.transfers.list).not.toHaveBeenCalled();
    expect(f.state.transfers.tr_1.amount_reversed).toBe(99250);
  });
});
