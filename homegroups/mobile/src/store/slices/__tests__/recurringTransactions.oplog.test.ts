/**
 * recurringTransactionsSlice thunks against the normalized Firebase operation
 * log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedDoc,
  seedQuery,
} from '../../../../__mocks__/firebase-modular/log';
import {
  createRecurringTransaction,
  deleteRecurringTransaction,
  fetchRecurringTransactions,
  toggleRecurringActive,
} from '../recurringTransactionsSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);
const TS = {__ts: expect.any(Number)};
const START = new Date('2026-12-15T00:00:00.000Z');

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

it('fetch reads the group schedule by next date', async () => {
  seedQuery('recurring_transactions', [
    {id: 'r1', groupId: 'g1', nextDate: START, isActive: true},
  ]);

  const action = await run(fetchRecurringTransactions('g1'));

  expect(action.payload.items.map((i: any) => i.id)).toEqual(['r1']);
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'recurring_transactions',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'nextDate', 'asc'],
      ],
    },
  ]);
});

it('create writes an active schedule with its id, creator and start date', async () => {
  const action = await run(
    createRecurringTransaction({
      groupId: 'g1',
      type: 'expense',
      amount: 75,
      description: 'Rent',
      category: 'rent',
      frequency: 'monthly',
      startDate: START,
    } as any),
  );

  const log = getOpLog();
  expect(log).toHaveLength(1);
  expect(log[0].op).toBe('set');
  expect(log[0].path).toBe(`recurring_transactions/${action.payload.id}`);
  expect(log[0].data).toEqual({
    id: action.payload.id,
    groupId: 'g1',
    type: 'expense',
    amount: 75,
    description: 'Rent',
    category: 'rent',
    frequency: 'monthly',
    nextDate: {__ts: START.getTime()},
    isActive: true,
    createdBy: 'u1',
    createdAt: TS,
    updatedAt: TS,
  });
});

it('create refuses when nobody is signed in and writes nothing', async () => {
  setCurrentUser(null);

  const action = await run(
    createRecurringTransaction({groupId: 'g1', startDate: START} as any),
  );

  expect(action.type).toBe('recurringTransactions/create/rejected');
  expect(getOpLog()).toEqual([]);
});

it('toggle updates isActive and the update time', async () => {
  seedDoc('recurring_transactions/r1', {groupId: 'g1', isActive: true});

  await run(toggleRecurringActive({id: 'r1', isActive: false}));

  expect(getOpLog()).toEqual([
    {
      op: 'update',
      path: 'recurring_transactions/r1',
      data: {isActive: false, updatedAt: TS},
    },
  ]);
});

it('delete removes the schedule', async () => {
  await run(deleteRecurringTransaction('r1'));

  expect(getOpLog()).toEqual([
    {op: 'delete', path: 'recurring_transactions/r1'},
  ]);
});
