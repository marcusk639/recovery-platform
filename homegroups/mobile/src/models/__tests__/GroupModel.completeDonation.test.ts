/**
 * GroupModel.completeDonation credits a group's treasury for one card
 * donation. The app can call it more than once for the same donation (the
 * payment sheet and Stripe's 3-D Secure return link both report success), and
 * the Stripe webhook marks the donation completed on its own, so the tests
 * assert on the resulting treasury, not on which calls were made.
 *
 * Firestore is an in-memory fake: documents by path, dotted field paths,
 * increment and serverTimestamp, and transactions that run one at a time
 * (the outcome Firestore's optimistic transactions guarantee).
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
        exists: data !== undefined,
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
  return firestore;
});

const store: Map<
  string,
  Record<string, any>
> = require('@react-native-firebase/firestore').__store;

const GROUP = 'groups/g1';
const DONATION = 'groups/g1/donations/don_1';
const UPDATED_GROUP = {id: 'g1'} as never;

const treasury = () => store.get(GROUP)!.treasury;
const donation = () => store.get(DONATION)!;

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

const complete = (clientDollars = 25) =>
  GroupModel.completeDonation('g1', clientDollars, 'don_1');

beforeEach(() => {
  seed();
  jest.spyOn(GroupModel, 'getById').mockResolvedValue(UPDATED_GROUP);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GroupModel.completeDonation — one credit per donation', () => {
  it('adds the donation to the balance and this month’s income', async () => {
    await expect(complete()).resolves.toBe(UPDATED_GROUP);
    expect(treasury()).toMatchObject({
      balance: 125,
      monthlyIncome: 65,
      summary: {monthlyIncome: 65, lastUpdated: 'SERVER_TIME'},
    });
    expect(donation()).toMatchObject({
      status: 'completed',
      completedAt: 'SERVER_TIME',
      treasuryCredited: true,
      treasuryCreditedAt: 'SERVER_TIME',
    });
  });

  it('credits once when the same donation is completed twice', async () => {
    await complete();
    await expect(complete()).resolves.toBe(UPDATED_GROUP);
    expect(treasury()).toMatchObject({
      balance: 125,
      monthlyIncome: 65,
      summary: {monthlyIncome: 65},
    });
  });

  it('credits once when two completions race', async () => {
    await Promise.all([complete(), complete(), complete()]);
    expect(treasury().balance).toBe(125);
    expect(treasury().monthlyIncome).toBe(65);
    expect(treasury().summary.monthlyIncome).toBe(65);
  });

  it('credits the charged amount stored on the donation, not the client’s', async () => {
    seed({amount: 1250});
    await complete(99);
    expect(treasury().balance).toBe(112.5);
    expect(treasury().monthlyIncome).toBe(52.5);
  });

  // The webhook (payment_intent.succeeded) sets status "completed" but never
  // credits the treasury, so "completed" must not stop the credit.
  it('still credits once after the webhook marked the donation completed', async () => {
    seed({status: 'completed', completedAt: 'WEBHOOK_TIME'});
    await complete();
    await complete();
    expect(treasury().balance).toBe(125);
    expect(donation()).toMatchObject({
      status: 'completed',
      completedAt: 'WEBHOOK_TIME',
      treasuryCredited: true,
    });
  });
});

describe('GroupModel.completeDonation — nothing is credited', () => {
  it('when the donation does not exist', async () => {
    store.delete(DONATION);
    await expect(complete()).rejects.toThrow('Donation record not found');
    expect(treasury().balance).toBe(100);
    expect(treasury().monthlyIncome).toBe(40);
  });

  it.each([undefined, 0, -500, 12.5, '2500', NaN])(
    'when the stored amount is not a positive whole number of cents (%p)',
    async amount => {
      seed({amount});
      await expect(complete()).rejects.toThrow('Donation amount is invalid');
      expect(treasury().balance).toBe(100);
      expect(donation().treasuryCredited).toBeUndefined();
      expect(donation().status).toBe('pending');
    },
  );
});
