// Notice claims under real concurrency. Firestore runs a transaction's body,
// and if a document it read changed before the commit, it runs the body again
// on fresh data. This fake does the same: both attempts read before either
// commits, the first commit wins, the second re-runs and sees the claim.
//
// Also: a stage held by another live claim is reported as 'held' (the event
// must fail and be retried, never answered as done), and a live achFinal
// claim suppresses 'lost' like a sent one.
jest.mock('firebase-admin', () => ({
  firestore: {
    FieldValue: { serverTimestamp: () => '__now__', arrayUnion: (...v: unknown[]) => v },
    Timestamp: { fromMillis: (ms: number) => ({ __ms: ms }) },
  },
}));

import type Stripe from 'stripe';
import { recordDisputeStage } from '../../webhooks/paymentDisputeRecord';

type Doc = Record<string, any>;

/** Optimistic transactions with a barrier: every body reads before any commits. */
function racingDb(docs: Record<string, Doc>, attempts: number) {
  const version: Record<string, number> = {};
  let arrived = 0;
  let open: () => void = () => undefined;
  const barrier = new Promise<void>((resolve) => (open = resolve));
  let firstRound = true;
  const runTransaction = async (fn: (txn: any) => Promise<any>): Promise<any> => {
    for (;;) {
      const seen: Record<string, number> = {};
      const writes: Array<[string, Doc]> = [];
      const result = await fn({
        get: async ({ path }: { path: string }) => {
          seen[path] = version[path] ?? 0;
          return { exists: path in docs, data: () => (docs[path] ? { ...docs[path] } : undefined) };
        },
        set: ({ path }: { path: string }, data: Doc) => writes.push([path, data]),
      });
      if (firstRound) {
        arrived += 1;
        if (arrived === attempts) open();
        await barrier;
      }
      const stale = Object.entries(seen).some(([p, v]) => (version[p] ?? 0) !== v);
      if (stale) continue; // contention: run the body again on fresh data
      for (const [path, data] of writes) {
        docs[path] = { ...(docs[path] ?? {}), ...data };
        version[path] = (version[path] ?? 0) + 1;
      }
      return result;
    }
  };
  const db = {
    collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }),
    runTransaction,
  } as any;
  return { db, endRace: () => (firstRound = false) };
}

const dispute = (status: string) =>
  ({ id: 'dp_1', amount: 80000, currency: 'usd', reason: 'fraudulent', status }) as Stripe.Dispute;
const payment = {
  chargeId: 'ch_1',
  paymentIntentId: null,
  houseId: 'house_1',
  method: 'card',
  takenCents: 79400,
  isRent: true,
};

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(5_000_000);
});

describe('notice claims under concurrency', () => {
  it('two events reading together: exactly one gets the stage, the other sees it held', async () => {
    const docs: Record<string, Doc> = {};
    const { db } = racingDb(docs, 2);

    const results = await Promise.all([
      recordDisputeStage(db, dispute('won'), payment, 'won'),
      recordDisputeStage(db, dispute('won'), payment, 'won'),
    ]);

    expect(results.sort()).toEqual(['due', 'held']);
    expect(docs['paymentDisputes/dp_1'].noticeClaims).toEqual({ won: 5_000_000 });
  });

  it('a stage held by a live claim is reported held, so the event is retried', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'needs_response',
        noticesSent: [],
        noticeClaims: { chargeback: 4_900_000 },
      },
    };
    const { db, endRace } = racingDb(docs, 1);
    endRace();

    expect(await recordDisputeStage(db, dispute('needs_response'), payment, 'chargeback')).toBe(
      'held',
    );
  });

  it("'lost' blocked only by a live achFinal claim is held, so its retry sees how achFinal ended", async () => {
    // notDue here would lose both notices if that achFinal push then failed.
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': {
        status: 'lost',
        noticesSent: [],
        noticeClaims: { achFinal: 4_990_000 },
      },
    };
    const { db, endRace } = racingDb(docs, 1);
    endRace();

    expect(
      await recordDisputeStage(
        db,
        dispute('lost'),
        { ...payment, method: 'us_bank_account' },
        'lost',
      ),
    ).toBe('held');
  });

  it('an ACH reversal is still told when the record already reads lost', async () => {
    const docs: Record<string, Doc> = {
      'paymentDisputes/dp_1': { status: 'lost', closedAt: 'then', noticesSent: [] },
    };
    const { db, endRace } = racingDb(docs, 1);
    endRace();

    expect(
      await recordDisputeStage(
        db,
        dispute('lost'),
        { ...payment, method: 'us_bank_account' },
        'achFinal',
      ),
    ).toBe('due');
  });
});
