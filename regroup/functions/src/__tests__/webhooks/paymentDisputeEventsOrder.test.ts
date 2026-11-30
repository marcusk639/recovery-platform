// Review follow-ups on the dispute lifecycle: events out of order, a stage
// told only after its push went out, an ACH dispute won after its reversal,
// rent that wasn't put back, and disputes on charges that aren't rent.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
// The notifier is injected; the real one loads the Firestore app at import.
jest.mock('../../util/notifications', () => ({ sendFcmToHouseAdmins: jest.fn() }));
const mockRecord = jest.fn((..._a: any[]) => Promise.resolve<string>('due'));
const mockMarkSent = jest.fn((..._a: any[]) => Promise.resolve());
const mockReleaseClaim = jest.fn((..._a: any[]) => Promise.resolve());
const mockStoredStatus = jest.fn((..._a: any[]) => Promise.resolve<string | null>(null));
jest.mock('../../webhooks/paymentDisputeRecord', () => ({
  recordDisputeStage: (...a: any[]) => mockRecord(...a),
  markNoticeSent: (...a: any[]) => mockMarkSent(...a),
  releaseNoticeClaim: (...a: any[]) => mockReleaseClaim(...a),
  storedDisputeStatus: (...a: any[]) => mockStoredStatus(...a),
  CLOSED_STATUSES: new Set(['won', 'lost', 'warning_closed', 'prevented']),
}));
const mockRestoreRent = jest.fn((..._a: any[]) => Promise.resolve(0));
const mockUndoRent = jest.fn((..._a: any[]) => Promise.resolve(0));
const mockRestoredFor = jest.fn((..._a: any[]) => Promise.resolve(0));
jest.mock('../../webhooks/disputeRentRestore', () => ({
  restoreDisputedRent: (...a: any[]) => mockRestoreRent(...a),
  undoDisputedRent: (...a: any[]) => mockUndoRent(...a),
  rentRestoredFor: (...a: any[]) => mockRestoredFor(...a),
}));

import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { handlePaymentDisputeEvent } from '../../webhooks/paymentDisputeEvents';
import { ctx, db, dispute, fakeStripe, run } from './paymentDisputeFakes';

beforeEach(() => {
  mockRecord.mockReset().mockResolvedValue('due');
  mockMarkSent.mockReset().mockResolvedValue(undefined);
  mockReleaseClaim.mockReset().mockResolvedValue(undefined);
  mockStoredStatus.mockReset().mockResolvedValue(null);
  mockRestoreRent.mockReset().mockResolvedValue(0);
  mockUndoRent.mockReset().mockResolvedValue(0);
  mockRestoredFor.mockReset().mockResolvedValue(80000);
});

describe('handlePaymentDisputeEvent: order, notices and non-rent charges', () => {
  it('a stale event after the dispute was won takes nothing (Stripe says won now)', async () => {
    const { stripe, state } = fakeStripe();
    await run('closed', dispute('won'), stripe); // no reversal yet, so nothing to return
    state.pinnedStatus = 'won';

    const notify = await run('funds_withdrawn', dispute('needs_response'), stripe);

    expect(state.reversals).toHaveLength(0);
    expect(mockRecord.mock.calls[1][3]).toBeNull(); // Stripe says won: the close tells that
    expect(notify).not.toHaveBeenCalled();
  });

  it('takes nothing when the stored record is already closed', async () => {
    const { stripe, state } = fakeStripe();
    mockStoredStatus.mockResolvedValue('won');

    await run('created', dispute('needs_response'), stripe);

    expect(state.reversals).toHaveLength(0);
  });

  it('marks a stage told only after its push went out', async () => {
    const { stripe } = fakeStripe();

    const notify = await run('created', dispute('needs_response'), stripe);

    expect(mockMarkSent).toHaveBeenCalledWith(db, 'dp_1', 'chargeback');
    expect(notify.mock.invocationCallOrder[0]).toBeLessThan(
      mockMarkSent.mock.invocationCallOrder[0],
    );
  });

  it('a push no token took is not marked told, and the event retries', async () => {
    // deliverToHouseAdmins reports 'failed' when every FCM send was rejected
    // for a reason that may pass (houseDelivery.test.ts has the FCM shapes).
    const { stripe } = fakeStripe();
    (stripe as any).__state.payload = dispute('needs_response');
    const notify = jest.fn().mockResolvedValue({ outcome: 'failed', failed: 2 });

    await expect(
      handlePaymentDisputeEvent('created', dispute('needs_response'), { stripe, db, ctx, notify }),
    ).rejects.toThrow(/not delivered/);
    expect(mockMarkSent).not.toHaveBeenCalled();
    expect(mockReleaseClaim).toHaveBeenCalledWith(db, 'dp_1', 'chargeback');
  });

  it('a notifier that throws releases the claim and fails the event, so the retry delivers', async () => {
    const { stripe } = fakeStripe();
    (stripe as any).__state.payload = dispute('needs_response');
    const notify = jest.fn().mockRejectedValue(new Error('firestore unavailable'));

    await expect(
      handlePaymentDisputeEvent('created', dispute('needs_response'), { stripe, db, ctx, notify }),
    ).rejects.toThrow('firestore unavailable');
    expect(mockReleaseClaim).toHaveBeenCalledWith(db, 'dp_1', 'chargeback');
    expect(mockMarkSent).not.toHaveBeenCalled();

    const retry = await run('created', dispute('needs_response'), stripe);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(mockMarkSent).toHaveBeenCalledWith(db, 'dp_1', 'chargeback');
  });

  it('a stage held by another live claim fails the event instead of answering it done', async () => {
    // Stripe retries it after the holder finishes (then: told) or the claim
    // expires (then: this event sends it).
    const { stripe } = fakeStripe();
    (stripe as any).__state.payload = dispute('needs_response');
    mockRecord.mockResolvedValue('held');
    const notify = jest.fn();

    await expect(
      handlePaymentDisputeEvent('created', dispute('needs_response'), { stripe, db, ctx, notify }),
    ).rejects.toThrow(/held/);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a house nobody can be reached at is marked told and logged, not retried forever', async () => {
    const { stripe } = fakeStripe();
    (stripe as any).__state.payload = dispute('needs_response');
    const notify = jest.fn().mockResolvedValue({ outcome: 'noRecipients' });

    await handlePaymentDisputeEvent('created', dispute('needs_response'), {
      stripe,
      db,
      ctx,
      notify,
    });

    expect(mockMarkSent).toHaveBeenCalledWith(db, 'dp_1', 'chargeback');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no reachable staff'), {
      disputeId: 'dp_1',
      houseId: 'house_1',
      stage: 'chargeback',
    });
  });

  it('a won notice says the share came back only when a payback transfer exists', async () => {
    const { stripe } = fakeStripe();
    await run('created', dispute('needs_response'), stripe);

    const notify = await run('closed', dispute('won'), stripe);

    expect(notify.mock.calls[0][2]).toMatch(
      /\$794\.00 taken back from your balance has been returned/,
    );
  });

  it("an ACH reversal later won: returns the share and takes the rent back off the resident's balance", async () => {
    const { stripe, state } = fakeStripe({ payment_method_details: { type: 'us_bank_account' } });
    await run('created', dispute('needs_response'), stripe);
    mockUndoRent.mockResolvedValue(80000);

    const notify = await run('closed', dispute('won'), stripe);

    expect(state.restores).toEqual([expect.objectContaining({ amount: 79400 })]);
    expect(mockUndoRent).toHaveBeenCalledWith(db, 'pi_1', 'dp_1');
    expect(notify.mock.calls[0][2]).toMatch(
      /\$800\.00 put back on the resident's balance has come off again/,
    );
  });

  it("names only the rent really put back on the resident's balance", async () => {
    const { stripe } = fakeStripe();
    mockRestoredFor.mockResolvedValue(0);

    const notify = await run('closed', dispute('lost'), stripe);

    expect(notify.mock.calls[0][2]).not.toMatch(/resident's balance/);
  });

  it('retries, not acknowledges, a same-mode platform event whose charge is missing', async () => {
    const { stripe } = fakeStripe();
    (stripe.charges.retrieve as jest.Mock).mockRejectedValue(
      Object.assign(new Error('gone'), {
        type: 'StripeInvalidRequestError',
        code: 'resource_missing',
      }),
    );
    (stripe as any).__state.payload = dispute('warning_needs_response');

    await expect(
      handlePaymentDisputeEvent('created', dispute('warning_needs_response'), {
        stripe,
        db,
        ctx,
        notify: jest.fn(),
      }),
    ).rejects.toThrow('gone');
  });

  it("acknowledges an event whose dispute this key can't see on another account", async () => {
    const { stripe } = fakeStripe();
    (stripe.disputes.retrieve as jest.Mock).mockRejectedValue(
      Object.assign(new Error('gone'), {
        type: 'StripeInvalidRequestError',
        code: 'resource_missing',
      }),
    );

    await handlePaymentDisputeEvent('created', dispute('needs_response'), {
      stripe,
      db,
      ctx: { ...ctx, account: 'acct_other' },
      notify: jest.fn(),
    });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it("a dispute on an operator's subscription invoice never touches rent or a house", async () => {
    // Subscription invoices are platform charges with no transfer and no
    // house or guest in their metadata.
    const { stripe, state } = fakeStripe({
      transfer: null,
      payment_intent: 'pi_invoice',
      metadata: {},
      application_fee_amount: null,
    });

    const notify = await run('closed', dispute('lost'), stripe);

    expect(state.reversals).toHaveLength(0);
    expect(mockRestoreRent).not.toHaveBeenCalled();
    expect(mockRecord.mock.calls[0][2]).toMatchObject({ isRent: false, houseId: null });
    expect(notify).not.toHaveBeenCalled();
  });
});
