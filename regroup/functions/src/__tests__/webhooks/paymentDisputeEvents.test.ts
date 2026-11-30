// One handler for a rent dispute's lifecycle (charge.dispute.created,
// .funds_withdrawn, .closed). Money moves first and every step is idempotent,
// so a Stripe or Firestore failure releases the event for a retry that repeats
// nothing. funds_withdrawn is what catches an inquiry that later escalates:
// the dispute's created event came while it took no money.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
// The notifier is injected; the real one loads the Firestore app at import.
jest.mock('../../util/notifications', () => ({ sendFcmToHouseAdmins: jest.fn() }));
const mockRecord = jest.fn((..._a: any[]) => Promise.resolve(true));
jest.mock('../../webhooks/paymentDisputeRecord', () => ({
  recordDisputeStage: (...a: any[]) => mockRecord(...a),
}));
const mockRestoreRent = jest.fn((..._a: any[]) => Promise.resolve(0));
jest.mock('../../webhooks/disputeRentRestore', () => ({
  restoreDisputedRent: (...a: any[]) => mockRestoreRent(...a),
}));

import type Stripe from 'stripe';
import { handlePaymentDisputeEvent } from '../../webhooks/paymentDisputeEvents';

const ctx = { eventId: 'evt_1', eventType: 'test', deployedLivemode: false };
const db = { marker: 'db' } as any;

// $800 rent, fee 2950 with a 600 margin: the house's share is 79400.
function fakeStripe(chargeExtra: Record<string, unknown> = {}) {
  const state = {
    reversals: [] as Array<{
      id: string;
      amount: number;
      currency: string;
      metadata: Record<string, string>;
    }>,
    restores: [] as Array<Record<string, unknown>>,
    transfer: { id: 'tr_1', amount: 80000, amount_reversed: 0, destination: 'acct_house' },
  };
  const charge = {
    id: 'ch_1',
    amount: 80000,
    application_fee_amount: 2950,
    transfer: 'tr_1',
    payment_intent: 'pi_1',
    metadata: { houseId: 'house_1', platformMarginCents: '600' },
    payment_method_details: { type: 'card' },
    ...chargeExtra,
  };
  const stripe = {
    charges: { retrieve: jest.fn(async () => charge) },
    transfers: {
      retrieve: jest.fn(async () => ({ ...state.transfer })),
      listReversals: jest.fn(async () => ({ data: state.reversals })),
      createReversal: jest.fn(
        async (_t: string, p: { amount: number; metadata: Record<string, string> }) => {
          const r = {
            id: `trr_${state.reversals.length + 1}`,
            amount: p.amount,
            currency: 'usd',
            metadata: p.metadata,
          };
          state.reversals.push(r);
          state.transfer.amount_reversed += p.amount;
          return r;
        },
      ),
      create: jest.fn(async (p: Record<string, unknown>) => {
        state.restores.push(p);
        return { id: 'tr_back', ...p };
      }),
      list: jest.fn(async (p: { transfer_group?: string }) => ({
        data: state.restores.filter((t) => t.transfer_group === p.transfer_group),
      })),
    },
  } as unknown as Stripe;
  return { stripe, state };
}

const dispute = (status: string, amount = 80000) =>
  ({
    id: 'dp_1',
    charge: 'ch_1',
    amount,
    status,
    reason: 'fraudulent',
    currency: 'usd',
  }) as unknown as Stripe.Dispute;

const run = async (
  event: 'created' | 'funds_withdrawn' | 'closed',
  d: Stripe.Dispute,
  s: Stripe,
) => {
  const notify = jest.fn(async (..._a: any[]) => undefined);
  await handlePaymentDisputeEvent(event, d, { stripe: s, db, ctx, notify });
  return notify;
};

beforeEach(() => {
  mockRecord.mockReset().mockResolvedValue(true);
  mockRestoreRent.mockReset().mockResolvedValue(0);
});

describe('handlePaymentDisputeEvent', () => {
  it("a card chargeback: takes the house's share, records it, tells money staff once", async () => {
    const { stripe, state } = fakeStripe();

    const notify = await run('created', dispute('needs_response'), stripe);

    expect(state.reversals).toEqual([expect.objectContaining({ amount: 79400 })]);
    expect(mockRecord).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ id: 'dp_1' }),
      expect.objectContaining({
        chargeId: 'ch_1',
        paymentIntentId: 'pi_1',
        houseId: 'house_1',
        method: 'card',
        takenCents: 79400,
      }),
      'chargeback',
    );
    expect(notify).toHaveBeenCalledWith(
      'house_1',
      expect.any(String),
      expect.stringContaining('$794.00'),
      'paymentDashboard',
    );
    expect(mockRestoreRent).not.toHaveBeenCalled();
  });

  it('an inquiry takes no money, and its notice says so', async () => {
    const { stripe, state } = fakeStripe();

    const notify = await run('created', dispute('warning_needs_response'), stripe);

    expect(state.reversals).toHaveLength(0);
    expect(mockRecord.mock.calls[0][3]).toBe('inquiry');
    expect(notify.mock.calls[0][2]).toMatch(/no money has moved/i);
  });

  it('an inquiry that escalates is reversed on funds_withdrawn', async () => {
    const { stripe, state } = fakeStripe();
    await run('created', dispute('warning_needs_response'), stripe);

    const notify = await run('funds_withdrawn', dispute('needs_response'), stripe);

    expect(state.reversals).toEqual([
      expect.objectContaining({
        amount: 79400,
        metadata: expect.objectContaining({ disputeId: 'dp_1' }),
      }),
    ]);
    expect(mockRecord.mock.calls[1][3]).toBe('chargeback');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('created and funds_withdrawn for one dispute reverse once', async () => {
    const { stripe, state } = fakeStripe();
    await run('created', dispute('needs_response'), stripe);
    mockRecord.mockResolvedValue(false); // the record says this stage was already told

    const notify = await run('funds_withdrawn', dispute('needs_response'), stripe);

    expect(state.reversals).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("an ACH reversal is final: takes the share and puts the rent back on the resident's balance", async () => {
    const { stripe, state } = fakeStripe({ payment_method_details: { type: 'us_bank_account' } });

    const notify = await run('created', dispute('needs_response'), stripe);

    expect(state.reversals).toHaveLength(1);
    expect(mockRestoreRent).toHaveBeenCalledWith(db, 'pi_1', 'dp_1', 80000);
    expect(mockRecord.mock.calls[0][3]).toBe('achFinal');
    expect(notify.mock.calls[0][2]).toMatch(/back on the resident's balance/);
  });

  it("a lost dispute keeps the reversal and puts the rent back on the resident's balance", async () => {
    const { stripe, state } = fakeStripe();
    await run('created', dispute('needs_response'), stripe);

    const notify = await run('closed', dispute('lost'), stripe);

    expect(state.reversals).toHaveLength(1);
    expect(state.restores).toHaveLength(0);
    expect(mockRestoreRent).toHaveBeenCalledWith(db, 'pi_1', 'dp_1', 80000);
    expect(mockRecord.mock.calls[1][3]).toBe('lost');
    expect(notify.mock.calls[0][2]).toMatch(/dispute fees/);
  });

  it('a lost dispute whose earlier events never arrived still takes the house\'s share', async () => {
    const { stripe, state } = fakeStripe();

    await run('closed', dispute('lost'), stripe);

    expect(state.reversals).toEqual([expect.objectContaining({ amount: 79400 })]);
    expect(mockRestoreRent).toHaveBeenCalledWith(db, 'pi_1', 'dp_1', 80000);
  });

  it("a won dispute returns what was taken and leaves the resident's balance alone", async () => {
    const { stripe, state } = fakeStripe();
    await run('created', dispute('needs_response'), stripe);

    await run('closed', dispute('won'), stripe);

    expect(state.restores).toEqual([
      expect.objectContaining({ amount: 79400, destination: 'acct_house' }),
    ]);
    expect(mockRestoreRent).not.toHaveBeenCalled();
    expect(mockRecord.mock.calls[1][3]).toBe('won');
  });

  it('a closed inquiry is recorded with no notice', async () => {
    const { stripe } = fakeStripe();

    const notify = await run('closed', dispute('warning_closed'), stripe);

    expect(mockRecord.mock.calls[0][3]).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it('a charge with no house still has its transfer reversed and its record written', async () => {
    const { stripe, state } = fakeStripe({ metadata: { platformMarginCents: '600' } });

    const notify = await run('created', dispute('needs_response'), stripe);

    expect(state.reversals).toHaveLength(1);
    expect(mockRecord.mock.calls[0][2]).toMatchObject({ houseId: null });
    expect(notify).not.toHaveBeenCalled();
  });

  it('a Stripe failure while reversing stops before anything is told or recorded', async () => {
    const { stripe } = fakeStripe();
    (stripe.transfers.createReversal as jest.Mock).mockRejectedValue(new Error('rate_limit'));

    const notify = jest.fn();
    await expect(
      handlePaymentDisputeEvent('created', dispute('needs_response'), { stripe, db, ctx, notify }),
    ).rejects.toThrow('rate_limit');
    expect(mockRecord).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('a failed rent restore releases the event before the record says it was handled', async () => {
    const { stripe } = fakeStripe();
    mockRestoreRent.mockRejectedValue(new Error('unavailable'));

    await expect(
      handlePaymentDisputeEvent('closed', dispute('lost'), { stripe, db, ctx, notify: jest.fn() }),
    ).rejects.toThrow('unavailable');
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("acknowledges an event whose charge this key can't see on another account", async () => {
    const { stripe } = fakeStripe();
    (stripe.charges.retrieve as jest.Mock).mockRejectedValue(
      Object.assign(new Error('gone'), {
        type: 'StripeInvalidRequestError',
        code: 'resource_missing',
      }),
    );

    const notify = jest.fn();
    await handlePaymentDisputeEvent('created', dispute('needs_response'), {
      stripe,
      db,
      ctx: { ...ctx, account: 'acct_other' },
      notify,
    });
    expect(mockRecord).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
