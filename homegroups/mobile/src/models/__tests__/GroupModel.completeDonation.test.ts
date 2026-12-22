/**
 * GroupModel.completeDonation runs after the app sees a card payment
 * succeed. The Stripe webhook is the only writer of the credit (one income
 * transaction per PaymentIntent; see the functions package's
 * donationPaymentIntent.test.ts), so the app must write nothing: not
 * groups/{id}.treasury.*, not the donation. It can be called more than once
 * for one payment (the payment sheet and Stripe's 3-D Secure return link both
 * report success), so the tests check every document is left as it was.
 *
 * Firestore is an in-memory fake: documents by path, dotted field paths,
 * increment and serverTimestamp, and transactions that run one at a time.
 */
import {GroupModel} from '../GroupModel';

jest.mock('@react-native-firebase/firestore', () => {
  type MockData = Record<string, any>;
  const store = new Map<string, MockData>();
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  const apply = (doc: MockData, patch: MockData) => {
    Object.entries(patch).forEach(([path, value]) => {
      const keys = path.split('.');
      const last = keys.pop() as string;
      const parent = keys.reduce((node, key) => {
        node[key] = node[key] ?? {};
        return node[key];
      }, doc);
      if (value && typeof value.__increment === 'number') {
        parent[last] = (parent[last] ?? 0) + value.__increment;
      } else if (value && value.__serverTimestamp) {
        parent[last] = 'SERVER_TIME';
      } else {
        parent[last] = value;
      }
    });
  };

  const ref = (path: string): any => ({
    path,
    id: path.split('/').pop(),
    collection: (name: string) => ({
      doc: (id: string) => ref(`${path}/${name}/${id}`),
    }),
    get: async () => {
      const data = store.get(path);
      return {
        exists: () => data !== undefined,
        id: path.split('/').pop(),
        data: () => (data === undefined ? undefined : clone(data)),
      };
    },
    update: async (patch: MockData) => {
      const doc = store.get(path);
      if (!doc) {
        throw new Error(`NOT_FOUND: ${path}`);
      }
      apply(doc, patch);
    },
  });

  let queue: Promise<unknown> = Promise.resolve();
  const runTransaction = (fn: (tx: unknown) => Promise<unknown>) => {
    const run = async () => {
      const writes: [any, MockData][] = [];
      const tx = {
        get: (docRef: any) => docRef.get(),
        update: (docRef: any, patch: MockData) => {
          writes.push([docRef, patch]);
          return tx;
        },
      };
      const result = await fn(tx);
      for (const [docRef, patch] of writes) {
        await docRef.update(patch);
      }
      return result;
    };
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const db = {
    collection: (name: string) => ({doc: (id: string) => ref(`${name}/${id}`)}),
    runTransaction,
    // Called once at import by services/firebase/config.
    settings: () => undefined,
  };
  const firestore: any = () => db;
  firestore.FieldValue = {
    increment: (n: number) => ({__increment: n}),
    serverTimestamp: () => ({__serverTimestamp: true}),
  };
  firestore.__store = store;
  return require('../../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    firestore,
  );
});

const store: Map<
  string,
  Record<string, any>
> = require('@react-native-firebase/firestore').__store;

const GROUP = 'groups/g1';
const DONATION = 'groups/g1/donations/don_1';
const UPDATED_GROUP = {id: 'g1'} as never;

/** The donation as createStripePaymentIntent writes it: amount in cents. */
function seed(donationFields: Record<string, unknown> = {}) {
  store.clear();
  store.set(GROUP, {
    name: 'Test Group',
    treasury: {balance: 100, monthlyIncome: 40, summary: {monthlyIncome: 40}},
  });
  store.set(DONATION, {
    userId: 'u1',
    amount: 2500,
    paymentMethod: 'stripe',
    transactionId: 'pi_1',
    status: 'pending',
    ...donationFields,
  });
}

const snapshot = () => JSON.parse(JSON.stringify([...store.entries()]));
const complete = () => GroupModel.completeDonation('g1');

beforeEach(() => {
  seed();
  jest.spyOn(GroupModel, 'getById').mockResolvedValue(UPDATED_GROUP);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GroupModel.completeDonation — the app never credits the treasury', () => {
  it('leaves the group treasury and the donation as they were', async () => {
    const before = snapshot();
    await complete();
    expect(snapshot()).toEqual(before);
    expect(store.get(GROUP)!.treasury.balance).toBe(100);
    expect(store.get(DONATION)!.status).toBe('pending');
  });

  it('writes nothing when the same donation is completed twice', async () => {
    const before = snapshot();
    await complete();
    await complete();
    expect(snapshot()).toEqual(before);
  });

  it('writes nothing when completions race', async () => {
    const before = snapshot();
    await Promise.all([complete(), complete(), complete()]);
    expect(snapshot()).toEqual(before);
  });

  it('leaves a donation the webhook completed as the webhook wrote it', async () => {
    seed({status: 'completed', completedAt: 'WEBHOOK_TIME'});
    const before = snapshot();
    await complete();
    expect(snapshot()).toEqual(before);
  });

  it('resolves to the refreshed group for the screen', async () => {
    await expect(complete()).resolves.toBe(UPDATED_GROUP);
    expect(GroupModel.getById).toHaveBeenCalledWith('g1');
  });
});

describe('GroupModel.completeDonation — no donation record needed', () => {
  it('writes nothing when the donation does not exist', async () => {
    store.delete(DONATION);
    const before = snapshot();
    await expect(complete()).resolves.toBe(UPDATED_GROUP);
    expect(snapshot()).toEqual(before);
  });

  it.each([undefined, 0, -500, 12.5, '2500', NaN])(
    'writes nothing whatever amount the donation stores (%p)',
    async amount => {
      seed({amount});
      const before = snapshot();
      await complete();
      expect(snapshot()).toEqual(before);
    },
  );

  it('rejects when the group cannot be refreshed, still writing nothing', async () => {
    jest.spyOn(GroupModel, 'getById').mockRejectedValue(new Error('offline'));
    const before = snapshot();
    await expect(complete()).rejects.toThrow('offline');
    expect(snapshot()).toEqual(before);
  });
});
