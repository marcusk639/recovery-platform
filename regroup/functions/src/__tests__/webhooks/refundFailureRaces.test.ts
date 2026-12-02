// The failed-refund handler against what can happen around it: a refund
// restored while it reads Stripe, a payback it can't make, and a push that went
// out but couldn't be recorded. (Review findings M3, M4, L2.)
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
jest.mock('../../util/staffDelivery', () => ({ deliverToStaff: jest.fn() }));
jest.mock('../../util/staffRecipients', () => ({ houseOwnerRecipients: jest.fn() }));

import { handleRefundFailed, type TellOwners } from '../../webhooks/refundFailure';
import { restoreRefundedRent } from '../../webhooks/refundRestore';
import { ctx, fakeDb, fakeStripe, paidAndRestored } from './refundFailureFakes';

function setup(docs = paidAndRestored(30000)) {
  const f = fakeStripe();
  const db = fakeDb(docs);
  const tellOwners = jest.fn<ReturnType<TellOwners>, Parameters<TellOwners>>(async () => ({
    outcome: 'sent' as const,
    sent: 1,
  }));
  const run = () => handleRefundFailed({ id: 're_1' }, { stripe: f.stripe, db, ctx, tellOwners });
  return { ...f, db, docs, tellOwners, run };
}

describe('handleRefundFailed, around other events', () => {
  it('a refund restored while it read Stripe: it reads again, so the new refund stays restored', async () => {
    const t = setup();
    t.state.refunds.push({ id: 're_1', amount: 30000, status: 'failed', created: 1 });
    const list = t.stripe.refunds.list.getMockImplementation()!;
    let first = true;
    t.stripe.refunds.list.mockImplementation(async (...a: any[]) => {
      const page = await (list as any)(...a);
      if (first) {
        first = false;
        // After that read: a $200 refund is made and charge.refunded restores it.
        t.state.refunds.push({ id: 're_2', amount: 20000, status: 'succeeded', created: 2 });
        await restoreRefundedRent(t.db, 'pi_1', 50000, Math.floor(Date.now() / 1000));
      }
      return page;
    });

    await t.run();

    // Read again (more than once while the restore's second hasn't passed).
    expect(t.stripe.refunds.list.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(t.docs['guests/g1'].rentOwed).toBe(20000);
    expect(t.docs['payments/pi_1']).toMatchObject({
      refundRestoredCents: 20000,
      refundedAmountCents: 20000,
      refundFailures: { re_1: { rentTakenBackCents: 30000 } },
    });
  });

  it("a payback it can't make fails the event and records nothing", async () => {
    const t = setup();
    t.state.refunds.push({ id: 're_1', amount: 30000, status: 'failed', created: 1 });
    t.reverse('tr_1', 29775, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
    t.state.transfers.tr_1.destination = '';

    await expect(t.run()).rejects.toThrow(/no destination/);
    expect(t.docs['payments/pi_1'].refundFailures).toBeUndefined();
    expect(t.docs['guests/g1'].rentOwed).toBe(30000);
    expect(t.tellOwners).not.toHaveBeenCalled();
  });

  it('a push that went out but was not recorded does not fail the event or push again', async () => {
    const t = setup();
    t.state.refunds.push({ id: 're_1', amount: 30000, status: 'failed', created: 1 });
    const update = t.db.collection('payments').doc('pi_1').update;
    const payments = t.db.collection;
    t.db.collection = (name: string) => {
      const col = payments(name);
      if (name !== 'payments') return col;
      return {
        doc: (id: string) => ({
          ...col.doc(id),
          update: async (data: Record<string, unknown>) => {
            if (Object.keys(data).some((k) => k.endsWith('.noticeSent'))) throw new Error('down');
            return update(data);
          },
        }),
      };
    };

    await expect(t.run()).resolves.toBeUndefined();
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
    // The claim is kept (it expires), so a redelivery now is held, not re-sent.
    await expect(t.run()).rejects.toThrow(/held/);
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
  });
});
