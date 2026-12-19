/**
 * In-memory Firestore for the createPaymentIntent in-flight cap tests. One
 * store serves both firebase-admin (the callable's own reads) and
 * api/firestore (rent/inFlightCap.ts), so a write landing between two reads
 * is seen by the later one, as a webhook commit would be. jest.mock factories
 * `require` this lazily (functions/CLAUDE.md, "Test mocking").
 */
type Doc = Record<string, unknown>;

/** Documents by `collection/id`. */
export const store: Record<string, Doc> = {};
export const attempts: Array<Doc & { id: string }> = [];
/** Every read in order: `collection/id`, or `rent-collection-attempts?guestId==<id>`. */
export const reads: string[] = [];
/** api/firestore collections whose reads throw (the callable's own reads never do); `create:<collection>` / `update:<collection>` fail writes. */
export const failing = new Set<string>();
/** Run once just before / just after a path is read: a commit landing then. */
export const beforeRead = new Map<string, () => void>();
export const afterRead = new Map<string, () => void>();

export function reset(): void {
  for (const k of Object.keys(store)) delete store[k];
  attempts.length = 0;
  reads.length = 0;
  failing.clear();
  beforeRead.clear();
  afterRead.clear();
  store['houses/house-1'] = {
    stripeAccountId: 'acct_h',
    stripeStatus: 'active',
    ownerId: 'owner-uid',
  };
  store['guests/guest-1'] = { userId: 'resident-uid', houseId: 'house-1', rentOwed: 50000 };
}

function once(hooks: Map<string, () => void>, path: string): void {
  const hook = hooks.get(path);
  hooks.delete(path);
  hook?.();
}

function snapshot(path: string, api: boolean) {
  reads.push(path);
  if (api && failing.has(path.split('/')[0])) throw new Error('firestore unavailable');
  once(beforeRead, path);
  const d = store[path] ? { ...store[path] } : undefined;
  once(afterRead, path);
  return { exists: d !== undefined, data: () => d, get: (k: string) => d?.[k] };
}

const collection = (name: string, api: boolean) => ({
  doc: (id: string) => ({ get: async () => snapshot(`${name}/${id}`, api) }),
});

/** Writes, logged into `reads` in order as `create <path>` / `update <path>`. */
function write(path: string, op: 'create' | 'update' | 'delete', data: Doc = {}) {
  reads.push(`${op} ${path}`);
  if (failing.has(`${op}:${path.split('/')[0]}`)) throw new Error('firestore unavailable');
  if (op === 'create' && store[path]) {
    throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
  }
  if (op === 'update' && !store[path]) throw new Error('5 NOT_FOUND');
  if (op === 'delete') {
    delete store[path];
    return;
  }
  store[path] = { ...(store[path] ?? {}), ...data };
}

/** A collection the code also writes (resident-payment-records). */
const writable = (name: string) => ({
  doc: (id: string) => ({
    get: async () => snapshot(`${name}/${id}`, true),
    create: async (data: Doc) => write(`${name}/${id}`, 'create', data),
    update: async (data: Doc) => write(`${name}/${id}`, 'update', data),
    delete: async () => write(`${name}/${id}`, 'delete'),
  }),
});

type Ref = {
  get(): Promise<unknown>;
  update(d: Doc): Promise<unknown>;
  delete(): Promise<unknown>;
};
/** Transactions run straight through (tests interleave with hooks); a failed write fails it. */
const ratsFirestore = {
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const writes: Promise<unknown>[] = [];
    const result = await fn({
      get: (ref: Ref) => ref.get(),
      update: (ref: Ref, data: Doc) => writes.push(ref.update(data)),
      delete: (ref: Ref) => writes.push(ref.delete()),
    });
    await Promise.all(writes);
    return result;
  },
};

export const adminFirestore = () => ({ collection: (name: string) => collection(name, false) });

type Filter = [string, string, unknown];
const matches = (a: Doc, [f, op, v]: Filter) =>
  op === 'in' ? (v as unknown[]).includes(a[f]) : a[f] === v;

/** rent-collection-attempts queries, chained; reads log `rent-collection-attempts?<f><op><v>&...`. */
function attemptQuery(filters: Filter[]) {
  return {
    where: (f: string, op: string, v: unknown) => attemptQuery([...filters, [f, op, v]]),
    get: async () => {
      const path = `rent-collection-attempts?${filters.map(([f, op, v]) => `${f}${op}${String(v)}`).join('&')}`;
      reads.push(path);
      if (failing.has('rent-collection-attempts')) throw new Error('firestore unavailable');
      once(beforeRead, path);
      const docs = attempts.filter((a) => filters.every((filter) => matches(a, filter)));
      return { docs: docs.map((a) => ({ id: a.id, ref: {}, data: () => a })) };
    },
  };
}

export const apiFirestore = () => ({
  ratsFirestore,
  guestCollection: collection('guests', true),
  paymentsCollection: collection('payments', true),
  residentPaymentCollection: writable('resident-payment-records'),
  rentCollectionAttemptCollection: {
    where: (f: string, op: string, v: unknown) => attemptQuery([[f, op, v]]),
  },
});

const DAY = 24 * 60 * 60 * 1000;
export const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
/** A serverTimestamp as read back: a Timestamp. */
export const stamp = (msAgo: number) => ({ toMillis: () => Date.now() - msAgo });

/** An autopay attempt of guest-1's, created a day ago unless overridden. */
export function attempt(id: string, data: Doc): void {
  attempts.push({ id, guestId: 'guest-1', houseId: 'house-1', createdAt: ago(DAY), ...data });
}

/** Stripe's create response; `replayed` mirrors the Idempotent-Replayed header. */
export function stripeIntent(replayed: boolean) {
  const pi = { id: 'pi_new', status: 'requires_payment_method', client_secret: 'pi_new_secret' };
  Object.defineProperty(pi, 'lastResponse', {
    enumerable: false,
    value: { headers: replayed ? { 'idempotent-replayed': 'true' } : {} },
  });
  return pi;
}
