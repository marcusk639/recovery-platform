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

type Doc = Record<string, any>;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 30, 12);
const ts = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

function fakeDb(docs: Record<string, Doc>) {
  const write = (path: string, data: Doc) => {
    const cur = (docs[path] = docs[path] ?? {});
    for (const [k, v] of Object.entries(data)) {
      cur[k] = v && typeof v === 'object' && '__inc' in v ? (cur[k] ?? 0) + v.__inc : v;
    }
  };
  const ref = (path: string) => ({
    path,
    get: async () => ({ id: path.split('/')[1], exists: path in docs, data: () => docs[path] }),
    set: async (data: Doc) => write(path, data),
  });
  return {
    collection: (name: string) => ({
      doc: (id: string) => ref(`${name}/${id}`),
      where: (f: string, _o: string, v: unknown) => ({
        limit: () => ({
          get: async () => ({
            docs: Object.entries(docs)
              .filter(([p, d]) => p.startsWith(`${name}/`) && d[f] === v)
              .map(([p, d]) => ({ id: p.split('/')[1], data: () => d })),
          }),
        }),
      }),
      // gatherEvidence's prior-payments query; none in these tests.
    }),
    runTransaction: async (fn: (t: any) => Promise<any>) =>
      fn({
        get: async (r: { path: string }) => ({ exists: r.path in docs, data: () => docs[r.path] }),
        set: (r: { path: string }, data: Doc) => write(r.path, data),
      }),
  } as any;
}

const pending = (extra: Doc = {}): Doc => ({
  disputeId: 'dp_1',
  houseId: 'house_1',
  paymentIntentId: null,
  amountCents: 80000,
  evidenceState: 'pending',
  status: 'needs_response',
  createdAt: ts(NOW - DAY),
  dueBy: ts(NOW + 10 * DAY),
  ...extra,
});

function fakeStripe(status = 'needs_response') {
  const update = jest.fn(async (_id: string, _p: unknown) => ({}));
  const retrieve = jest.fn(async (id: string) => ({
    id,
    status,
    evidence_details: { submission_count: 0 },
  }));
  return {
    stripe: { disputes: { update, retrieve }, files: { create: jest.fn() } } as unknown as Stripe,
    update,
    retrieve,
  };
}
const storage = { read: jest.fn() };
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
});
