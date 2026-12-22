/**
 * In-memory Firestore and Stripe fakes for the createGroupWithSubscription
 * replay suites (*.attempt, *.reservation, *.writes). Suites wire them in
 * with `jest.mock(path, () => require("./createGroupFakes").<module>)`.
 *
 * Batches and transactions apply atomically. `create` fails with gRPC
 * ALREADY_EXISTS (code 6) when the document exists, as the Admin SDK does.
 * Not a test suite: jest's testMatch only collects *.test.ts.
 */
type Doc = Record<string, any>;
type Op = { kind: 'set' | 'create' | 'update' | 'delete'; path: string; data: Doc };

export const fakes = {
  store: {} as Record<string, Doc>,
  autoIds: 0,
  /** Top-level group IDs written with batch.create / batch.set. */
  groupCreates: [] as string[],
  groupSets: [] as string[],
  /** The paths each committed batch wrote, in commit order. */
  batches: [] as string[][],
  /** Thrown by the next commit before it applies anything. */
  failCommit: null as Error | null,
  /** Thrown by the next commit after it applied (a lost acknowledgement). */
  failAfterCommit: null as Error | null,
  /** Called on every document read; may throw to fail that read. */
  onGet: (_path: string): void => undefined,
  /** Awaited after a read took its data: lets another call run in between. */
  afterGet: async (_path: string): Promise<void> => undefined,
  /** Runs the next group-saving transaction twice, as the SDK retries one. */
  retryTransaction: false,
};

export const alreadyExists = () => Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });

function apply(ops: Op[]): void {
  if (ops.some((op) => op.kind === 'create' && op.path in fakes.store)) {
    throw alreadyExists();
  }
  for (const { kind, path, data } of ops) {
    if (kind === 'delete') {
      delete fakes.store[path];
    } else {
      fakes.store[path] = kind === 'update' ? { ...fakes.store[path], ...data } : { ...data };
    }
  }
}

const isGroupDoc = (path: string) => /^groups\/[^/]+$/.test(path);

function docRef(path: string): any {
  const id = path.split('/').pop();
  return {
    id,
    path,
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
    get: async () => {
      fakes.onGet(path);
      const data = fakes.store[path];
      await fakes.afterGet(path);
      return { id, exists: data !== undefined, data: () => data };
    },
    update: async (data: Doc) => apply([{ kind: 'update', path, data }]),
    delete: async () => {
      delete fakes.store[path];
    },
  };
}

type Filter = { field: string; op: '==' | '<' | 'in'; value: any };
const millis = (v: any) => (typeof v?.toMillis === 'function' ? v.toMillis() : v);
const matches = (doc: Doc, { field, op, value }: Filter) =>
  op === '=='
    ? doc[field] === value
    : op === 'in'
      ? value.includes(doc[field])
      : millis(doc[field]) < millis(value);

/** A query over a collection's direct documents: where ==, where <, limit. */
function queryRef(path: string, filters: Filter[], max = Infinity): any {
  return {
    where: (field: string, op: Filter['op'], value: any) =>
      queryRef(path, [...filters, { field, op, value }], max),
    limit: (n: number) => queryRef(path, filters, n),
    get: async () => {
      const docs = Object.keys(fakes.store)
        .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .filter((p) => filters.every((f) => matches(fakes.store[p], f)))
        .slice(0, max)
        .map((p) => ({ id: docRef(p).id, ref: docRef(p), data: () => fakes.store[p] }));
      return { empty: docs.length === 0, size: docs.length, docs };
    },
  };
}

function collectionRef(path: string): any {
  return {
    ...queryRef(path, []),
    doc: (id?: string) => docRef(`${path}/${id ?? `auto${++fakes.autoIds}`}`),
  };
}

function writer(ops: Op[]) {
  return {
    set: (ref: any, data: Doc, options?: { merge?: boolean }) => {
      if (isGroupDoc(ref.path)) fakes.groupSets.push(ref.id);
      ops.push({ kind: options?.merge ? 'update' : 'set', path: ref.path, data });
    },
    create: (ref: any, data: Doc) => {
      if (isGroupDoc(ref.path)) fakes.groupCreates.push(ref.id);
      ops.push({ kind: 'create', path: ref.path, data });
    },
    update: (ref: any, data: Doc) => ops.push({ kind: 'update', path: ref.path, data }),
    delete: (ref: any) => ops.push({ kind: 'delete', path: ref.path, data: {} }),
  };
}

function batch(): any {
  const ops: Op[] = [];
  return {
    ...writer(ops),
    commit: async () => {
      const before = fakes.failCommit;
      if (before) {
        fakes.failCommit = null;
        throw before;
      }
      apply(ops);
      fakes.batches.push(ops.map((op) => op.path));
      const after = fakes.failAfterCommit;
      if (after) {
        fakes.failAfterCommit = null;
        throw after;
      }
    },
  };
}

/**
 * A transaction. One that writes a group document honors failCommit and
 * failAfterCommit, as a batch does, so suites can fail the group's commit.
 */
async function runTransaction(fn: (tx: any) => Promise<unknown>) {
  const ops: Op[] = [];
  const result = await fn({ ...writer(ops), get: (ref: any) => ref.get() });
  const savesGroup = ops.some((op) => isGroupDoc(op.path));
  const before = savesGroup ? fakes.failCommit : null;
  if (before) {
    fakes.failCommit = null;
    throw before;
  }
  apply(ops);
  if (savesGroup) fakes.batches.push(ops.map((op) => op.path));
  if (savesGroup && fakes.retryTransaction) {
    // The commit applied but its acknowledgement was lost (e.g. UNAVAILABLE):
    // the SDK runs the whole function again.
    fakes.retryTransaction = false;
    return runTransaction(fn);
  }
  const after = savesGroup ? fakes.failAfterCommit : null;
  if (after) {
    fakes.failAfterCommit = null;
    throw after;
  }
  return result;
}

export const firebaseModule = {
  db: {
    collection: (path: string) => collectionRef(path),
    batch: () => batch(),
    runTransaction,
  },
};

export const adminModule = {
  firestore: {
    FieldValue: { serverTimestamp: () => '__TS__', delete: () => undefined },
    Timestamp: {
      // Frozen at the call, like a real Timestamp.
      now: () => {
        const ms = Date.now();
        return { toMillis: () => ms };
      },
      fromMillis: (ms: number) => ({ toMillis: () => ms }),
    },
  },
};

export const schedulerModule = {
  onSchedule: (_opts: unknown, handler: unknown) => handler,
};

export const stripeMock = {
  customersCreate: jest.fn(),
  customersDel: jest.fn(),
  subscriptionsCreate: jest.fn(),
  subscriptionsCancel: jest.fn(),
  subscriptionsRetrieve: jest.fn(),
};

export const stripeModule = {
  stripe: {
    customers: {
      create: (...a: unknown[]) => stripeMock.customersCreate(...a),
      del: (...a: unknown[]) => stripeMock.customersDel(...a),
    },
    subscriptions: {
      create: (...a: unknown[]) => stripeMock.subscriptionsCreate(...a),
      cancel: (...a: unknown[]) => stripeMock.subscriptionsCancel(...a),
      retrieve: (...a: unknown[]) => stripeMock.subscriptionsRetrieve(...a),
    },
  },
  productIdGroup: 'prod_group',
  getDefaultPriceForProduct: async () => 'price_group',
  TRIAL_PERIOD_DAYS: 7,
};

export const httpsModule = {
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
};

export const loggerModule = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

export const subscription = (id: string, status = 'trialing') => ({
  id,
  status,
  customer: 'cus_1',
  items: { data: [{ id: `si_${id}`, price: { id: 'price_group' } }] },
});

export const UID = 'user-1';
export const ATTEMPT = 'lx1abc-k3j9f0q2zz';
export const MEETING = {
  name: 'Mon',
  type: 'AA',
  day: 'Monday',
  time: '7:00 PM',
};

/** Resets the fakes; call from beforeEach after jest.clearAllMocks(). */
export function resetFakes(): void {
  fakes.store = {
    'users/user-1': { email: 'a@example.com' },
    'users/user-2': { email: 'b@example.com' },
  };
  fakes.autoIds = 0;
  fakes.groupCreates = [];
  fakes.groupSets = [];
  fakes.batches = [];
  fakes.failCommit = null;
  fakes.failAfterCommit = null;
  fakes.onGet = () => undefined;
  fakes.afterGet = async () => undefined;
  fakes.retryTransaction = false;
  stripeMock.customersCreate.mockResolvedValue({ id: 'cus_1' });
  stripeMock.customersDel.mockResolvedValue({ deleted: true });
  stripeMock.subscriptionsCreate.mockResolvedValue(subscription('sub_1'));
  stripeMock.subscriptionsCancel.mockResolvedValue({});
  stripeMock.subscriptionsRetrieve.mockImplementation(async (id: string) => subscription(id));
}

/** Calls the callable as `uid` with the given request data. */
export function callAs(handler: unknown, data: Doc, uid = UID): Promise<any> {
  return (handler as (req: unknown) => Promise<any>)({
    auth: { uid, token: {} },
    data,
  });
}

/** A valid request, with an attemptId unless `extra` overrides it. */
export const payload = (extra: Doc = {}) => ({
  groupData: { name: 'Serenity' },
  meetings: [MEETING],
  paymentMethodId: 'pm_1',
  attemptId: ATTEMPT,
  ...extra,
});

/** The top-level group documents in the store. */
export const groupPaths = () => Object.keys(fakes.store).filter(isGroupDoc);
