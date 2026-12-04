// Staging and submitting the evidence for rent disputes Regroup answers.
// The hourly job submits a pending dispute 72 hours before its deadline, or 5
// days after it was recorded, whichever comes first; it re-reads the dispute
// from Stripe first and never submits one that isn't waiting for an answer;
// a Stripe error leaves the record pending for the next run.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-admin', () => ({
  firestore: {
    FieldValue: { serverTimestamp: () => '__now__', increment: (n: number) => ({ __inc: n }) },
  },
}));

import type Stripe from 'stripe';
import {
  EVIDENCE_CLAIM_MS,
  stageDisputeEvidence,
  submitDueDisputeEvidence,
} from '../../disputes/evidenceSubmit';

import {
  DAY,
  HOUR,
  LEASE,
  NOW,
  fakeDb,
  fakeStripe,
  orderedBy,
  pending,
  storage,
  ts,
  writes,
  type Doc,
} from './evidenceSubmitFakes';

const run = (docs: Record<string, Doc>, stripe: Stripe) =>
  submitDueDisputeEvidence({ db: fakeDb(docs), stripe, storage }, NOW);

describe('stageDisputeEvidence', () => {
  it('stages the ledger without submitting it, and records when', async () => {
    const docs = { 'paymentDisputes/dp_1': pending() };
    const { stripe, update } = fakeStripe();

    expect(await stageDisputeEvidence({ db: fakeDb(docs), stripe, storage }, 'dp_1')).toBe(
      'staged',
    );

    expect(update).toHaveBeenCalledWith(
      'dp_1',
      expect.objectContaining({
        submit: false,
        evidence: expect.objectContaining({ product_description: expect.any(String) }),
      }),
    );
    expect(docs['paymentDisputes/dp_1']).toMatchObject({ evidenceStagedAt: '__now__' });
  });

  it.each(['submitted', 'closed', 'notContestable', 'manual'])(
    'leaves a %s dispute alone',
    async (state) => {
      const docs = { 'paymentDisputes/dp_1': pending({ evidenceState: state }) };
      const { stripe, update } = fakeStripe();
      expect(await stageDisputeEvidence({ db: fakeDb(docs), stripe, storage }, 'dp_1')).toBe(
        'skipped',
      );
      expect(update).not.toHaveBeenCalled();
    },
  );
});

describe('stageDisputeEvidence once', () => {
  it('stages a dispute only once (created and funds_withdrawn both arrive)', async () => {
    const docs = { 'paymentDisputes/dp_1': pending() };
    const { stripe, update } = fakeStripe();
    const deps = { db: fakeDb(docs), stripe, storage };

    await stageDisputeEvidence(deps, 'dp_1');
    expect(await stageDisputeEvidence(deps, 'dp_1')).toBe('skipped');

    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe('submitDueDisputeEvidence', () => {
  it('submits a dispute whose deadline is 72 hours away or less', async () => {
    const docs = { 'paymentDisputes/dp_1': pending({ dueBy: ts(NOW + 71 * HOUR) }) };
    const { stripe, update } = fakeStripe();

    const result = await run(docs, stripe);

    expect(update).toHaveBeenCalledWith('dp_1', expect.objectContaining({ submit: true }));
    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceState: 'submitted',
      evidenceSubmittedAt: '__now__',
      evidenceClaimedAt: null,
    });
    expect(result).toMatchObject({ submitted: 1, failed: 0 });
  });

  it('submits a dispute recorded 5 days ago, however far its deadline', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({ createdAt: ts(NOW - 5 * DAY), dueBy: ts(NOW + 20 * DAY) }),
    };
    const { stripe, update } = fakeStripe();
    await run(docs, stripe);
    expect(update).toHaveBeenCalledWith('dp_1', expect.objectContaining({ submit: true }));
  });

  it('only stages a dispute not yet due, once', async () => {
    const docs = { 'paymentDisputes/dp_1': pending() };
    const { stripe, update } = fakeStripe();

    await run(docs, stripe);
    await run(docs, stripe);

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('dp_1', expect.objectContaining({ submit: false }));
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
  });

  it.each(['under_review', 'warning_under_review', 'won', 'lost', 'warning_closed'])(
    'never submits a dispute Stripe shows as %s (answered elsewhere, or decided)',
    async (status) => {
      const docs = { 'paymentDisputes/dp_1': pending({ dueBy: ts(NOW + HOUR) }) };
      const { stripe, update } = fakeStripe(status);

      await run(docs, stripe);

      expect(update).not.toHaveBeenCalled();
      expect(docs['paymentDisputes/dp_1']).toMatchObject({ evidenceState: 'closed' });
    },
  );

  it.each([
    ['marked not rent', { isRent: false }],
    ['with no rent marker', { isRent: undefined }],
  ])(
    'never sends anything for a pending dispute %s (an operator subscription invoice, say)',
    async (_label, extra) => {
      const docs = { 'paymentDisputes/dp_1': pending({ dueBy: ts(NOW + HOUR), ...extra }) };
      const { stripe, update, retrieve } = fakeStripe();

      const result = await run(docs, stripe);

      expect(update).not.toHaveBeenCalled();
      expect(retrieve).not.toHaveBeenCalled();
      expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('manual');
      expect(result).toMatchObject({ submitted: 0, staged: 0, failed: 0 });
    },
  );

  it('the webhook never stages a pending dispute that is not rent', async () => {
    const docs = { 'paymentDisputes/dp_1': pending({ isRent: false }) };
    const { stripe, update } = fakeStripe();
    expect(await stageDisputeEvidence({ db: fakeDb(docs), stripe, storage }, 'dp_1')).toBe(
      'skipped',
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('skips a dispute another run is working on', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({
        dueBy: ts(NOW + HOUR),
        evidenceClaimedAt: NOW - EVIDENCE_CLAIM_MS / 2,
      }),
    };
    const { stripe, update } = fakeStripe();
    await run(docs, stripe);
    expect(update).not.toHaveBeenCalled();
  });

  it('takes over a claim left by a run that died', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({
        dueBy: ts(NOW + HOUR),
        evidenceClaimedAt: NOW - EVIDENCE_CLAIM_MS - 1,
      }),
    };
    const { stripe, update } = fakeStripe();
    await run(docs, stripe);
    expect(update).toHaveBeenCalledWith('dp_1', expect.objectContaining({ submit: true }));
  });

  it('a Stripe error leaves the record pending and counted, for the next run', async () => {
    const docs = { 'paymentDisputes/dp_1': pending({ dueBy: ts(NOW + HOUR) }) };
    const { stripe, update } = fakeStripe();
    update.mockRejectedValue(
      Object.assign(new Error('rate limited'), {
        type: 'StripeRateLimitError',
        code: 'rate_limit',
      }),
    );

    const result = await run(docs, stripe);

    expect(docs['paymentDisputes/dp_1']).toMatchObject({
      evidenceState: 'pending',
      evidenceAttempts: 1,
      evidenceLastError: 'StripeRateLimitError:rate_limit',
      evidenceClaimedAt: null,
    });
    expect(result).toMatchObject({ submitted: 0, failed: 1 });
  });

  it('one failed dispute does not stop the others', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({ dueBy: ts(NOW + HOUR) }),
      'paymentDisputes/dp_2': pending({ disputeId: 'dp_2', dueBy: ts(NOW + HOUR) }),
    };
    const { stripe, update } = fakeStripe();
    update.mockRejectedValueOnce(new Error('boom'));

    const result = await run(docs, stripe);

    expect(result).toMatchObject({ submitted: 1, failed: 1 });
  });

  it('takes the most urgent disputes first', async () => {
    orderedBy.length = 0;
    const { stripe } = fakeStripe();
    await run({ 'paymentDisputes/dp_1': pending() }, stripe);
    expect(orderedBy).toEqual(['dueBy asc']);
  });

  it('closes, without staging, a dispute decided before it was due', async () => {
    const docs = { 'paymentDisputes/dp_1': pending() };
    const { stripe, update } = fakeStripe('lost');
    await run(docs, stripe);
    expect(update).not.toHaveBeenCalled();
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('closed');
  });

  it("counts the 5 days from the evidence window's opening (an escalated inquiry gets them again)", async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({
        createdAt: ts(NOW - 6 * DAY),
        evidenceWindowStartAt: ts(NOW - HOUR),
        dueBy: ts(NOW + 10 * DAY),
      }),
    };
    const { stripe, update } = fakeStripe();
    await run(docs, stripe);
    expect(update).toHaveBeenCalledWith('dp_1', expect.objectContaining({ submit: false }));
    expect(docs['paymentDisputes/dp_1'].evidenceState).toBe('pending');
  });

  it('submits without the staff files when Stripe refuses them, and marks the files', async () => {
    const docs = {
      'paymentDisputes/dp_1': pending({
        dueBy: ts(NOW + HOUR),
        staffEvidence: [{ storagePath: LEASE, kind: 'lease' }],
      }),
    };
    const { stripe, update } = fakeStripe();
    update.mockRejectedValueOnce(
      Object.assign(new Error('too large'), { type: 'StripeInvalidRequestError', statusCode: 400 }),
    );

    const result = await run(docs, stripe);

    expect(update).toHaveBeenCalledTimes(2);
    expect((update.mock.calls[0][1] as any).evidence.service_documentation).toBe('file_lease');
    expect((update.mock.calls[1][1] as any).evidence.service_documentation).toBeUndefined();
    expect(result).toMatchObject({ submitted: 1, failed: 0 });
    expect(Object.values(docs['paymentDisputes/dp_1'].staffEvidenceFiles)).toEqual([
      { rejected: 'refused_on_submit' },
    ]);
  });

  it('never rewrites staffEvidence, so an entry staff add during a run is kept', async () => {
    writes.length = 0;
    const docs = {
      'paymentDisputes/dp_1': pending({ staffEvidence: [{ storagePath: LEASE, kind: 'lease' }] }),
    };
    const { stripe } = fakeStripe();
    await run(docs, stripe);
    expect(writes).not.toContain('staffEvidence');
    expect(Object.keys(docs['paymentDisputes/dp_1'].staffEvidenceFiles)).toHaveLength(1);
  });
});
