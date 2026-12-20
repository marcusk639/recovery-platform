/**
 * createGroupWithSubscription replay safety: a client attemptId makes the
 * callable idempotent per user attempt, so a retry after a timeout, a second
 * request from the same wizard, or a concurrent duplicate returns the first
 * group instead of creating a second group and subscription. Calls without
 * an attemptId (older app builds) keep the old per-request behavior.
 *
 * The Firestore mock commits batches atomically and makes batch.create fail
 * with gRPC ALREADY_EXISTS (code 6) when the document exists, as the Admin
 * SDK does.
 */

jest.mock('firebase-admin', () => ({
  firestore: {
    FieldValue: { serverTimestamp: () => '__TS__' },
    Timestamp: { now: () => '__NOW__' },
  },
}));

jest.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

jest.mock('firebase-functions/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const mockCustomersCreate = jest.fn();
const mockSubscriptionsCreate = jest.fn();
const mockSubscriptionsCancel = jest.fn();
jest.mock('../utils/stripe', () => ({
  stripe: {
    customers: { create: mockCustomersCreate },
    subscriptions: {
      create: mockSubscriptionsCreate,
      cancel: mockSubscriptionsCancel,
    },
  },
  productIdGroup: 'prod_group',
  getDefaultPriceForProduct: jest.fn().mockResolvedValue('price_group'),
  TRIAL_PERIOD_DAYS: 7,
}));

type Doc = Record<string, any>;
let store: Record<string, Doc> = {};
let autoIds = 0;
const groupCreates: string[] = [];
const groupSets: string[] = [];

function docRef(path: string): any {
  const id = path.split('/').pop();
  return {
    id,
    path,
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
    get: async () => ({ exists: path in store, data: () => store[path] }),
  };
}

function collectionRef(path: string): any {
  return {
    doc: (id?: string) => docRef(`${path}/${id ?? `auto${++autoIds}`}`),
  };
}

function batch(): any {
  const ops: Array<() => void> = [];
  const creates: string[] = [];
  return {
    set: (ref: any, data: Doc) => {
      if (ref.path.startsWith('groups/') && !ref.path.includes('/service')) {
        groupSets.push(ref.id);
      }
      ops.push(() => (store[ref.path] = data));
    },
    create: (ref: any, data: Doc) => {
      creates.push(ref.path);
      groupCreates.push(ref.id);
      ops.push(() => (store[ref.path] = data));
    },
    commit: async () => {
      if (creates.some((p) => p in store)) {
        throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
      }
      ops.forEach((op) => op());
    },
  };
}

jest.mock('../utils/firebase', () => ({
  db: {
    collection: (path: string) => collectionRef(path),
    batch: () => batch(),
  },
}));

import { createGroupWithSubscription } from '../callable/createGroupWithSubscription';

const UID = 'user-1';
const ATTEMPT = 'lx1abc-k3j9f0q2zz';
const MEETING = { name: 'Mon', type: 'AA', day: 'Monday', time: '7:00 PM' };

const call = (data: Doc, uid = UID): Promise<any> =>
  (createGroupWithSubscription as any)({ auth: { uid, token: {} }, data });

const payload = (extra: Doc = {}) => ({
  groupData: { name: 'Serenity' },
  meetings: [MEETING],
  paymentMethodId: 'pm_1',
  attemptId: ATTEMPT,
  ...extra,
});

const subscription = (id: string) => ({
  id,
  status: 'trialing',
  items: { data: [{ id: `si_${id}` }] },
});

beforeEach(() => {
  jest.clearAllMocks();
  store = { 'users/user-1': { email: 'a@example.com' } };
  store['users/user-2'] = { email: 'b@example.com' };
  autoIds = 0;
  groupCreates.length = 0;
  groupSets.length = 0;
  mockCustomersCreate.mockResolvedValue({ id: 'cus_1' });
  mockSubscriptionsCreate.mockResolvedValue(subscription('sub_1'));
  mockSubscriptionsCancel.mockResolvedValue({});
});

describe('createGroupWithSubscription — with an attemptId', () => {
  it('returns the first group on a replay instead of creating a second', async () => {
    const first = await call(payload());
    const second = await call(payload({ paymentMethodId: 'pm_2' }));

    expect(second.groupId).toBe(first.groupId);
    expect(second.subscriptionId).toBe('sub_1');
    expect(second.group.stripeSubscriptionId).toBe('sub_1');
    expect(second.replayed).toBe(true);
    expect(mockCustomersCreate).toHaveBeenCalledTimes(1);
    expect(mockSubscriptionsCreate).toHaveBeenCalledTimes(1);
    expect(groupCreates).toEqual([first.groupId]);
  });

  it("scopes the attempt to the caller, so another user's same ID creates their own group", async () => {
    const mine = await call(payload());
    const theirs = await call(payload(), 'user-2');
    expect(theirs.groupId).not.toBe(mine.groupId);
    expect(theirs.replayed).toBeUndefined();
    expect(mockSubscriptionsCreate).toHaveBeenCalledTimes(2);
  });

  it("keys Stripe on the attempt's group and the payment method", async () => {
    const { groupId } = await call(payload());
    expect(mockCustomersCreate.mock.calls[0][1]).toEqual({
      idempotencyKey: `grp-${groupId}-pm_1-customer`,
    });
    expect(mockSubscriptionsCreate.mock.calls[0][1]).toEqual({
      idempotencyKey: `grp-${groupId}-pm_1-subscription`,
    });
  });

  it('lets a retry with a new card proceed after the first attempt failed', async () => {
    mockSubscriptionsCreate.mockRejectedValueOnce(new Error('card_declined'));
    await expect(call(payload())).rejects.toMatchObject({ code: 'internal' });

    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.replayed).toBeUndefined();
    expect(retry.subscriptionId).toBe('sub_1');
    expect(mockSubscriptionsCreate.mock.calls[1][1].idempotencyKey).toBe(
      `grp-${retry.groupId}-pm_2-subscription`,
    );
  });

  it('cancels its own subscription and returns the winner when a concurrent duplicate commits first', async () => {
    mockSubscriptionsCreate.mockImplementationOnce(async () => {
      // The other request commits while this one is talking to Stripe.
      await call(payload());
      return subscription('sub_mine');
    });
    mockSubscriptionsCreate.mockResolvedValueOnce(subscription('sub_winner'));

    const result = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(result.subscriptionId).toBe('sub_winner');
    expect(result.replayed).toBe(true);
    expect(mockSubscriptionsCancel).toHaveBeenCalledTimes(1);
    expect(mockSubscriptionsCancel).toHaveBeenCalledWith('sub_mine');
    const groups = Object.keys(store).filter((p) => /^groups\/[^/]+$/.test(p));
    expect(groups).toHaveLength(1);
  });

  it('does not cancel the subscription it shares with the winner (same Stripe key)', async () => {
    mockSubscriptionsCreate.mockImplementationOnce(async () => {
      await call(payload());
      return subscription('sub_1');
    });

    const result = await call(payload());
    expect(result.subscriptionId).toBe('sub_1');
    expect(mockSubscriptionsCancel).not.toHaveBeenCalled();
  });

  it('refuses an existing attempt group the caller is no longer an admin of', async () => {
    const { groupId } = await call(payload());
    store[`groups/${groupId}`].admins = ['someone-else'];
    jest.clearAllMocks();
    await expect(call(payload())).rejects.toMatchObject({
      code: 'already-exists',
    });
    expect(mockCustomersCreate).not.toHaveBeenCalled();
  });

  it.each([['short'], [123], ['has spaces in it'], ['x'.repeat(65)]])(
    'rejects a malformed attemptId (%p) before touching Stripe',
    async (attemptId) => {
      await expect(call(payload({ attemptId }))).rejects.toMatchObject({
        code: 'invalid-argument',
      });
      expect(mockCustomersCreate).not.toHaveBeenCalled();
    },
  );
});

describe('createGroupWithSubscription — without an attemptId (older apps)', () => {
  it.each([[undefined], [null]])(
    'keeps per-request behavior when attemptId is %p',
    async (attemptId) => {
      const first = await call(payload({ attemptId }));
      const second = await call(payload({ attemptId }));
      expect(second.groupId).not.toBe(first.groupId);
      expect(mockCustomersCreate.mock.calls[0][1]).toEqual({
        idempotencyKey: `grp-${first.groupId}-customer`,
      });
      expect(groupSets).toEqual([first.groupId, second.groupId]);
      expect(groupCreates).toEqual([]);
    },
  );
});
