// The evidence job never lets one bad input cost a dispute by default: in the
// last 24 hours before the deadline, a dispute that already failed is answered
// with the bare ledger (no staff files, no earlier payments) rather than
// retried past its deadline; an inquiry that escalates while the job submits
// stays pending for its new response; and a failed error write never stops the
// rest of the run.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-admin', () => {
  // Each server timestamp is a distinct time, as each write's commit time is.
  let tick = 0;
  return {
    firestore: {
      FieldValue: {
        serverTimestamp: () => {
          const ms = Date.UTC(2026, 10, 30, 12) - 100 * 3600 * 1000 + (tick += 1000);
          return { toMillis: () => ms, toDate: () => new Date(ms) };
        },
        increment: (n: number) => ({ __inc: n }),
      },
      Timestamp: {
        fromMillis: (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) }),
      },
    },
  };
});

import type Stripe from 'stripe';
import { submitDueDisputeEvidence } from '../../disputes/evidenceSubmit';
import { recordDisputeStage } from '../../webhooks/paymentDisputeRecord';
import {
  HOUR,
  LEASE,
  NOW,
  fakeDb,
  fakeStripe,
  pending,
  storage,
  ts,
  type Doc,
} from './evidenceSubmitFakes';

const run = (docs: Record<string, Doc>, stripe: Stripe) =>
  submitDueDisputeEvidence({ db: fakeDb(docs), stripe, storage }, NOW);

const apiError = () =>
  Object.assign(new Error('Stripe is having trouble'), { type: 'StripeAPIError', code: 'api' });

describe('submitDueDisputeEvidence: last chance before the deadline', () => {
  it('answers a dispute that already failed with the bare ledger in its last 24 hours', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({
        dueBy: ts(NOW + 20 * HOUR),
        evidenceAttempts: 3,
        staffEvidence: [{ storagePath: LEASE, kind: 'lease' }],
      }),
    };
    const { stripe, update } = fakeStripe();
    update.mockRejectedValueOnce(apiError());

    const result = await run(docs, stripe);

    expect(update).toHaveBeenCalledTimes(2);
    const bare = (update.mock.calls[1][1] as any).evidence;
    expect(bare.service_documentation).toBeUndefined();
    expect(bare.uncategorized_text).toContain('$800.00');
    expect((update.mock.calls[1][1] as any).submit).toBe(true);
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('submitted');
    expect(result).toMatchObject({ submitted: 1, failed: 0 });
  });

  it.each([
    ['its first failure (one more full try next hour)', { dueBy: ts(NOW + 20 * HOUR) }],
    ['more than 24 hours left', { dueBy: ts(NOW + 30 * HOUR), evidenceAttempts: 3 }],
  ])('keeps retrying in full on %s', async (_label, extra) => {
    const docs = { 'paymentDisputes/dp_1': pending(extra) };
    const { stripe, update } = fakeStripe();
    update.mockRejectedValueOnce(apiError());

    const result = await run(docs, stripe);

    expect(update).toHaveBeenCalledTimes(1);
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
    expect(result).toMatchObject({ submitted: 0, failed: 1 });
  });
});

describe('submitDueDisputeEvidence: races and failures', () => {
  it('leaves pending an inquiry that escalated while it was being answered, then answers the chargeback', async () => {
    // Real record transitions: the webhook's recordDisputeStage writes the
    // record at the inquiry and again at the escalation, which lands while the
    // job is submitting the inquiry's answer.
    const docs: Record<string, Doc> = {};
    const db = fakeDb(docs);
    const dispute = (status: string) =>
      ({
        id: 'dp_1',
        amount: 80000,
        currency: 'usd',
        reason: 'fraudulent',
        status,
        evidence_details: { due_by: (NOW + HOUR) / 1000 },
      }) as unknown as Stripe.Dispute;
    const payment = {
      chargeId: 'ch_1',
      paymentIntentId: null,
      houseId: 'house_1',
      method: 'card',
      takenCents: 0,
      isRent: true,
    };
    await recordDisputeStage(db, dispute('warning_needs_response'), payment, 'inquiry');
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');

    const { stripe, update, retrieve } = fakeStripe('warning_needs_response');
    update.mockImplementationOnce(async () => {
      await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback');
      return {};
    });
    await submitDueDisputeEvidence({ db, stripe, storage }, NOW);

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceState: 'pending',
      evidenceClaimedAt: null,
    });

    // The next run answers the chargeback.
    retrieve.mockResolvedValue({
      id: 'dp_1',
      status: 'needs_response',
      evidence_details: { submission_count: 1 },
    });
    await submitDueDisputeEvidence({ db, stripe, storage }, NOW);
    expect(update).toHaveBeenCalledTimes(2);
    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceState: 'submitted',
      evidenceSubmittedStatus: 'needs_response',
    });
  });

  it('also leaves pending an answered inquiry whose record says chargeback with an unmoved window (a record from before the window rule)', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': pending({ status: 'warning_needs_response', dueBy: ts(NOW + HOUR) }),
    };
    const { stripe, update } = fakeStripe('warning_needs_response');
    update.mockImplementationOnce(async () => {
      docs['paymentDisputes/dp_1'] = { ...docs['paymentDisputes/dp_1'], status: 'needs_response' };
      return {};
    });

    await run(docs, stripe);

    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
  });

  it('a failed error write does not stop the rest of the run', async () => {
    const docs: Record<string, Doc> = {
      // Every write to this record throws (frozen), the claim and the error write alike.
      'paymentDisputes/dp_1': Object.freeze(pending({ dueBy: ts(NOW + HOUR) })),
      'paymentDisputes/dp_2': pending({ disputeId: 'dp_2', dueBy: ts(NOW + 2 * HOUR) }),
    };
    const { stripe } = fakeStripe();

    const result = await run(docs, stripe);

    expect(docs['paymentDisputes/dp_2'].evidenceState).toBe('submitted');
    expect(result).toMatchObject({ submitted: 1, failed: 1 });
  });
});
