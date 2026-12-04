// A dispute on a charge whose refund failed and was paid back to the house: the
// failed refund's reversal is still on the transfer, so the dispute takes the
// house's share from the payback for what the transfer no longer holds, and a
// won dispute returns everything it took.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type Stripe from 'stripe';
import {
  restoreTransferAfterWonDispute,
  reverseTransferForDispute,
} from '../../webhooks/transferReversals';
import { ctx, fakeStripe } from './refundFailureFakes';

const dispute = (status: string) =>
  ({ id: 'dp_1', charge: 'ch_1', amount: 100000, status }) as unknown as Stripe.Dispute;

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

const disputeTaken = (f: ReturnType<typeof fakeStripe>) =>
  [...(f.state.reversals.tr_1 ?? []), ...(f.state.reversals.tr_pb ?? [])]
    .filter((r) => r.metadata.disputeId === 'dp_1')
    .reduce((s, r) => s + r.amount, 0);

describe('a dispute after a failed refund was paid back', () => {
  it("takes the house's whole share: 750 from the transfer, the rest from the payback, once", async () => {
    const f = failedAndPaidBack();

    expect(await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx)).toBe(true);
    expect(await reverseTransferForDispute(f.stripe, dispute('lost'), ctx)).toBe(false);

    expect(disputeTaken(f)).toBe(99250);
    expect(f.state.reversals.tr_pb).toEqual([
      expect.objectContaining({
        amount: 98500,
        metadata: { reason: 'dispute', disputeId: 'dp_1', chargeId: 'ch_1', fromPayback: 'true' },
      }),
    ]);
  });

  it('a retry after the payback part failed completes it', async () => {
    const f = failedAndPaidBack();
    const real = f.stripe.transfers.createReversal.getMockImplementation()!;
    f.stripe.transfers.createReversal.mockImplementation(async (id: string, p: any) => {
      if (id === 'tr_pb') throw Object.assign(new Error('api'), { type: 'StripeAPIError' });
      return real(id, p);
    });
    await expect(
      reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx),
    ).rejects.toThrow('api');
    f.stripe.transfers.createReversal.mockImplementation(real);
    expect(await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx)).toBe(true);

    expect(disputeTaken(f)).toBe(99250);
    expect(f.state.reversals.tr_1.filter((r) => r.metadata.disputeId === 'dp_1')).toHaveLength(1);
  });

  it('a won dispute returns all it took, from the transfer and the payback', async () => {
    const f = failedAndPaidBack();
    await reverseTransferForDispute(f.stripe, dispute('needs_response'), ctx);

    expect(await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx)).toBe(99250);
    expect(await restoreTransferAfterWonDispute(f.stripe, dispute('won'), ctx)).toBe(99250);

    const restores = f.state.created.filter(
      (c) => c.params.transfer_group === 'dispute-restore-dp_1',
    );
    expect(restores.map((c) => c.params.amount)).toEqual([99250]);
  });
});
