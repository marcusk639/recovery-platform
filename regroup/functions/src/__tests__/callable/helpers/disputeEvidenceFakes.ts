/**
 * Fakes for the dispute evidence callables' tests: an in-memory Firestore
 * (docs keyed by "collection/id", equality queries, a transaction with
 * get/update), a Storage bucket of object metadata, house-roles tiers, and a
 * log recorder.
 *
 * Usage (factories read this module lazily, so its state is shared):
 *   jest.mock('firebase-admin', () => jest.requireActual('./helpers/disputeEvidenceFakes').adminMock());
 */
export type Doc = Record<string, unknown>;

export const store: Record<string, Doc> = {};
export const writes: Array<{ op: string; path: string; data: Doc }> = [];
export const logs: Array<{ level: string; args: unknown[] }> = [];
export const tiers: Record<string, string> = {};
/** Storage objects by path; a missing path answers 404. */
export const objects: Record<string, { size: number; contentType: string }> = {};
export const storageCalls: string[] = [];

/** A Firestore Timestamp stand-in the code reads with toMillis(). */
export const ts = (ms: number) => ({ toMillis: () => ms });

const snapOf = (path: string) => {
  const data = store[path];
  return {
    id: path.split('/')[1],
    exists: !!data,
    get: (f: string) => data?.[f],
    data: () => data,
  };
};

const refOf = (name: string, id: string) => ({
  path: `${name}/${id}`,
  get: async () => snapOf(`${name}/${id}`),
});

type Filter = [string, unknown];
const queryOf = (name: string, filters: Filter[], max = Infinity) => ({
  where: (field: string, _op: string, value: unknown) =>
    queryOf(name, [...filters, [field, value]], max),
  limit: (n: number) => queryOf(name, filters, n),
  get: async () => ({
    docs: Object.keys(store)
      .filter((p) => p.startsWith(`${name}/`))
      .filter((p) => filters.every(([f, v]) => store[p][f] === v))
      .slice(0, max)
      .map(snapOf),
  }),
});

export function adminMock() {
  const firestore = Object.assign(
    () => ({
      collection: (name: string) => ({
        doc: (id: string) => refOf(name, id),
        ...queryOf(name, []),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async (ref: { path: string }) => snapOf(ref.path),
          update: (ref: { path: string }, data: Doc) => {
            if (!store[ref.path]) throw new Error(`no document: ${ref.path}`);
            writes.push({ op: 'update', path: ref.path, data });
            store[ref.path] = { ...store[ref.path], ...data };
          },
        }),
    }),
    {
      FieldValue: { serverTimestamp: () => '__serverTimestamp__' },
      Timestamp: { now: () => ts(1_700_000_000_000) },
    },
  );
  const storage = () => ({
    bucket: () => ({
      file: (path: string) => ({
        getMetadata: async () => {
          storageCalls.push(path);
          const meta = objects[path];
          if (!meta) throw Object.assign(new Error('No such object'), { code: 404 });
          return [{ size: String(meta.size), contentType: meta.contentType }];
        },
      }),
    }),
  });
  return { firestore, storage, __esModule: true, default: { firestore, storage } };
}

export const loggerMock = () => {
  const at =
    (level: string) =>
    (...args: unknown[]) =>
      logs.push({ level, args });
  return { logger: { info: at('info'), warn: at('warn'), error: at('error'), debug: at('debug') } };
};

export const roleStoreMock = () => ({
  readRoleTier: async (houseId: string, uid: string) => tiers[`${houseId}_${uid}`] ?? null,
});

export const DAY = 24 * 3600 * 1000;
export const NOW = 1_700_000_000_000;
export const FOLDER = 'houses/h1/dispute-evidence/du_1/';

export function resetFakes(): void {
  for (const bag of [store, tiers, objects] as Array<Record<string, unknown>>) {
    for (const k of Object.keys(bag)) delete bag[k];
  }
  writes.length = 0;
  logs.length = 0;
  storageCalls.length = 0;
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  store['houses/h1'] = { ownerId: 'owner' };
  store['houses/h2'] = { ownerId: 'otherOwner' };
  tiers.h1_manager = 'manager';
  tiers.h1_peer = 'peerLeader';
  tiers.h1_res = 'resident';
  store['paymentDisputes/du_1'] = {
    disputeId: 'du_1',
    houseId: 'h1',
    paymentIntentId: 'pi_1',
    amountCents: 100000,
    isRent: true,
    status: 'needs_response',
    evidenceState: 'pending',
    dueBy: ts(NOW + 10 * DAY),
    evidenceWindowStartAt: ts(NOW),
    staffEvidence: [],
  };
  objects[`${FOLDER}lease-a1.pdf`] = { size: 1_000_000, contentType: 'application/pdf' };
  objects[`${FOLDER}communication-b2.png`] = { size: 2_000_000, contentType: 'image/png' };
  objects[`${FOLDER}other-c3.jpg`] = { size: 1_400_000, contentType: 'image/jpeg' };
}
