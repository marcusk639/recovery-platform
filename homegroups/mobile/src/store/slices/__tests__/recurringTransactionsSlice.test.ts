/**
 * Characterization of recurringTransactionsSlice at the Firestore boundary:
 * recurring_transactions paths, query constraints, written data, document
 * mapping, payloads, state and rejections. Oddities are pinned as they are,
 * with a comment.
 */
import {
  buildStore,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  freezeTime,
  now,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
  signOut,
} from './firebaseFakeExtensions';
import recurringTransactions, {
  createRecurringTransaction,
  deleteRecurringTransaction,
  fetchRecurringTransactions,
  selectRecurringByGroup,
  toggleRecurringActive,
} from '../recurringTransactionsSlice';

const COLL = 'recurring_transactions';
const NOW_ISO = '2026-03-10T23:30:00.000Z';
const make = () => buildStore({recurringTransactions});

const rentDoc = {
  groupId: 'g1',
  type: 'expense',
  amount: 50,
  description: 'Rent',
  category: 'rent',
  frequency: 'monthly',
  nextDate: fakeTimestamp('2026-04-01T00:00:00Z'),
  dayOfMonth: 1,
  isActive: true,
  createdBy: 'user-9',
  createdAt: fakeTimestamp('2026-01-01T00:00:00Z'),
  updatedAt: fakeTimestamp('2026-02-01T00:00:00Z'),
};
const rent = {
  ...rentDoc,
  id: 'r1',
  nextDate: '2026-04-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};

beforeEach(() => {
  resetFirebaseFake();
  freezeTime(NOW_ISO);
});
afterEach(() => jest.useRealTimers());

describe('fetchRecurringTransactions', () => {
  it("queries the group's items by nextDate and maps the documents", async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- omitted on purpose
    const {createdAt, updatedAt, ...bare} = rentDoc;
    respondTo(
      'get',
      COLL,
      querySnapshot([
        {id: 'r1', data: rentDoc},
        {
          id: 'r2',
          data: {...bare, nextDate: fakeTimestamp('2026-05-01T00:00:00Z')},
        },
      ]),
    );
    const store = make();
    const result: any = await store.dispatch(fetchRecurringTransactions('g1'));
    expect(firebaseCalls()).toEqual([
      {
        op: 'get',
        path: COLL,
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'nextDate', 'asc'],
        ],
      },
    ]);
    // Missing createdAt/updatedAt fall back to the device clock.
    expect(result.payload.items).toEqual([
      rent,
      {
        ...rent,
        id: 'r2',
        nextDate: '2026-05-01T00:00:00.000Z',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
    ]);
    expect(store.getState().recurringTransactions).toMatchObject({
      status: 'succeeded',
      groupIds: {g1: ['r1', 'r2']},
    });
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', COLL, new Error('index'));
    const store = make();
    expect(
      ((await store.dispatch(fetchRecurringTransactions('g1'))) as any).payload,
    ).toBe('index');
    expect(store.getState().recurringTransactions).toMatchObject({
      status: 'failed',
      error: 'index',
    });
    failOn('get', COLL, {});
    expect(
      ((await make().dispatch(fetchRecurringTransactions('g1'))) as any)
        .payload,
    ).toBe('Failed to fetch recurring transactions');
  });

  it('rejects a document without nextDate with the TypeError message', async () => {
    respondTo('get', COLL, querySnapshot([{id: 'r1', data: {groupId: 'g1'}}]));
    const result: any = await make().dispatch(fetchRecurringTransactions('g1'));
    expect(result.payload).toMatch(/toDate/);
  });
});

describe('createRecurringTransaction', () => {
  const params = {
    groupId: 'g1',
    type: 'expense' as const,
    amount: 50,
    description: 'Rent',
    category: 'rent',
    frequency: 'monthly' as any,
    startDate: new Date('2026-04-01T00:00:00Z'),
  };

  it('writes a new auto-id document stamped with one Timestamp.now()', async () => {
    const store = make();
    const result: any = await store.dispatch(
      createRecurringTransaction(params),
    );
    expect(firebaseCalls()).toEqual([
      {
        op: 'set',
        path: `${COLL}/auto-id-1`,
        data: {
          id: 'auto-id-1',
          groupId: 'g1',
          type: 'expense',
          amount: 50,
          description: 'Rent',
          category: 'rent',
          frequency: 'monthly',
          nextDate: fakeTimestamp('2026-04-01T00:00:00.000Z'),
          isActive: true,
          createdBy: 'user-1',
          createdAt: now(),
          updatedAt: now(),
        },
      },
    ]);
    // Oddity: the payload is built from the params, so createdBy and
    // dayOfMonth are undefined although the document has a createdBy.
    expect(result.payload).toEqual({
      id: 'auto-id-1',
      groupId: 'g1',
      type: 'expense',
      amount: 50,
      description: 'Rent',
      category: 'rent',
      frequency: 'monthly',
      nextDate: '2026-04-01T00:00:00.000Z',
      dayOfMonth: undefined,
      isActive: true,
      createdBy: undefined,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    });
    expect(selectRecurringByGroup(store.getState() as any, 'g1')).toEqual([
      result.payload,
    ]);
  });

  it('rejects signed-out callers before allocating an id', async () => {
    signOut();
    const store = make();
    const result: any = await store.dispatch(
      createRecurringTransaction(params),
    );
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    // No pending/rejected cases: status and error are untouched.
    expect(store.getState().recurringTransactions).toMatchObject({
      status: 'idle',
      error: null,
    });
  });

  it('rejects with the write error and stores nothing', async () => {
    failOn('set', `${COLL}/auto-id-1`, new Error('rules'));
    const store = make();
    const result: any = await store.dispatch(
      createRecurringTransaction(params),
    );
    expect(result.payload).toBe('rules');
    expect(store.getState().recurringTransactions.groupIds).toEqual({});
  });
});

describe('toggleRecurringActive and deleteRecurringTransaction', () => {
  const loaded = async () => {
    respondTo('get', COLL, querySnapshot([{id: 'r1', data: rentDoc}]));
    const store = make();
    await store.dispatch(fetchRecurringTransactions('g1'));
    return store;
  };

  it('updates isActive with a fresh updatedAt', async () => {
    const store = await loaded();
    const result: any = await store.dispatch(
      toggleRecurringActive({id: 'r1', isActive: false}),
    );
    expect(firebaseCalls()[1]).toEqual({
      op: 'update',
      path: `${COLL}/r1`,
      data: {isActive: false, updatedAt: now()},
    });
    expect(result.payload).toEqual({id: 'r1', isActive: false});
    expect(
      store.getState().recurringTransactions.entities.entities.r1?.isActive,
    ).toBe(false);
  });

  it('rejects a failed toggle and keeps the entity as it was', async () => {
    const store = await loaded();
    failOn('update', `${COLL}/r1`, {});
    const result: any = await store.dispatch(
      toggleRecurringActive({id: 'r1', isActive: false}),
    );
    expect(result.payload).toBe('Failed to update recurring transaction');
    expect(
      store.getState().recurringTransactions.entities.entities.r1?.isActive,
    ).toBe(true);
  });

  // Oddity: delete removes the entity but leaves its id in groupIds; the
  // selector filters the dangling id out.
  it('deletes the document and the entity, leaving groupIds alone', async () => {
    const store = await loaded();
    const result: any = await store.dispatch(deleteRecurringTransaction('r1'));
    expect(firebaseCalls()[1]).toEqual({op: 'delete', path: `${COLL}/r1`});
    expect(result.payload).toBe('r1');
    expect(store.getState().recurringTransactions.groupIds).toEqual({
      g1: ['r1'],
    });
    expect(selectRecurringByGroup(store.getState() as any, 'g1')).toEqual([]);
  });

  it('rejects a failed delete and keeps the entity', async () => {
    const store = await loaded();
    failOn('delete', `${COLL}/r1`, new Error('rules'));
    const result: any = await store.dispatch(deleteRecurringTransaction('r1'));
    expect(result.payload).toBe('rules');
    expect(selectRecurringByGroup(store.getState() as any, 'g1')).toHaveLength(
      1,
    );
  });
});
