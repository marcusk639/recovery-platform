// Fakes for evidenceSubmit.test.ts: a Firestore whose set(..., { merge: true })
// merges nested maps as Firestore does, a Stripe with the dispute and file
// calls the evidence job makes, and a Storage reader. Not a test file.
import type Stripe from 'stripe';

export type Doc = Record<string, any>;
export const HOUR = 3600 * 1000;
export const DAY = 24 * HOUR;
export const NOW = Date.UTC(2026, 10, 30, 12);
export const ts = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

export const writes: string[] = [];
const copy = (d: Doc | undefined): Doc | undefined => (d ? { ...d } : d);
const isPlainMap = (v: unknown) =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !('__inc' in v) && !('toMillis' in v);

export function fakeDb(docs: Record<string, Doc>) {
  // set(..., { merge: true }) as Firestore does it: nested maps merge.
  const write = (path: string, data: Doc) => {
    const cur = (docs[path] = docs[path] ?? {});
    for (const [k, v] of Object.entries(data)) {
      writes.push(k);
      if (v && typeof v === 'object' && '__inc' in v) cur[k] = (cur[k] ?? 0) + v.__inc;
      else if (isPlainMap(v) && isPlainMap(cur[k])) cur[k] = { ...cur[k], ...v };
      else cur[k] = v;
    }
  };
  const ref = (path: string) => ({
    path,
    // A snapshot is a copy, as Firestore gives: later writes don't change it.
    get: async () => ({
      id: path.split('/')[1],
      exists: path in docs,
      data: () => copy(docs[path]),
    }),
    set: async (data: Doc) => write(path, data),
  });
  return {
    collection: (name: string) => ({
      doc: (id: string) => ref(`${name}/${id}`),
      where: (f: string, _o: string, v: unknown) => ({
        orderBy: (field: string, dir: string) => {
          orderedBy.push(`${field} ${dir}`);
          return {
            limit: () => ({
              get: async () => ({
                docs: Object.entries(docs)
                  .filter(([p, d]) => p.startsWith(`${name}/`) && d[f] === v)
                  .map(([p, d]) => ({ id: p.split('/')[1], data: () => d })),
              }),
            }),
          };
        },
      }),
    }),
    runTransaction: async (fn: (t: any) => Promise<any>) =>
      fn({
        get: async (r: { path: string }) => ({
          exists: r.path in docs,
          data: () => copy(docs[r.path]),
        }),
        set: (r: { path: string }, data: Doc) => write(r.path, data),
      }),
  } as any;
}

export const orderedBy: string[] = [];

export const pending = (extra: Doc = {}): Doc => ({
  disputeId: 'dp_1',
  houseId: 'house_1',
  paymentIntentId: null,
  amountCents: 80000,
  isRent: true,
  evidenceState: 'pending',
  status: 'needs_response',
  createdAt: ts(NOW - DAY),
  dueBy: ts(NOW + 10 * DAY),
  ...extra,
});

export function fakeStripe(status = 'needs_response') {
  const update = jest.fn(async (_id: string, _p: unknown) => ({}));
  const retrieve = jest.fn(async (id: string) => ({
    id,
    status,
    evidence_details: { submission_count: 0 },
  }));
  const create = jest.fn(async () => ({ id: 'file_lease' }));
  return {
    stripe: { disputes: { update, retrieve }, files: { create } } as unknown as Stripe,
    update,
    retrieve,
  };
}
export const storage = {
  read: jest.fn(async () => ({
    data: Buffer.from('pdf'),
    contentType: 'application/pdf',
    name: 'lease.pdf',
  })),
};
export const LEASE = 'houses/house_1/dispute-evidence/dp_1/lease.pdf';
