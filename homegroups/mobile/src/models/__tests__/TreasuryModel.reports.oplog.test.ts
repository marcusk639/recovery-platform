/**
 * TreasuryModel's reads, prudent reserve and financial reports against the
 * normalized Firebase operation log (TreasuryModel.oplog.test.ts covers the
 * transaction writes).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * model moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
  seedQuery,
} from '../../../__mocks__/firebase-modular/log';
import {TreasuryModel} from '../TreasuryModel';

const TS = {__ts: expect.any(Number)};
const START = new Date('2026-10-01T00:00:00.000Z');
const END = new Date('2026-10-31T23:59:59.000Z');

const seedOverview = () =>
  seedDoc('treasury_overviews/g1', {
    groupId: 'g1',
    balance: 1000,
    monthlyIncome: 50,
    monthlyExpenses: 20,
    prudentReserve: 600,
    lastUpdated: new Date(),
    lastMonthReset: new Date(),
  });

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

describe('getTransactions', () => {
  it('reads the group transactions newest first, up to the limit', async () => {
    seedQuery('transactions', [
      {id: 't1', groupId: 'g1', type: 'income', amount: 5, createdAt: START},
    ]);

    const list = await TreasuryModel.getTransactions('g1', 25);

    expect(list.map(t => t.id)).toEqual(['t1']);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'transactions',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'createdAt', 'desc'],
          ['limit', 25],
        ],
      },
    ]);
  });
});

describe('getTreasuryStats', () => {
  it('reads the overview and derives available funds', async () => {
    seedOverview();

    const stats = await TreasuryModel.getTreasuryStats('g1');

    expect(stats).toMatchObject({balance: 1000, availableFunds: 400});
    expect(getOpLog()).toEqual([{op: 'get', path: 'treasury_overviews/g1'}]);
  });

  it('returns defaults without writing when the overview is missing', async () => {
    const stats = await TreasuryModel.getTreasuryStats('g1');

    expect(stats).toMatchObject({balance: 0, prudentReserve: 600});
    expect(getOpLog()).toEqual([{op: 'get', path: 'treasury_overviews/g1'}]);
  });

  // onTransactionWrite creates the overview on a group's first transaction
  // without a prudentReserve field; the screen calls prudentReserve.toFixed.
  const seedTriggerOverview = (lastMonthReset: Date) =>
    seedDoc('treasury_overviews/g1', {
      groupId: 'g1',
      balance: 12.34,
      monthlyIncome: 12.34,
      monthlyExpenses: 0,
      lastUpdated: new Date(),
      lastMonthReset,
    });

  it('defaults the reserve when the trigger-created overview has none', async () => {
    seedTriggerOverview(new Date());

    const stats = await TreasuryModel.getTreasuryStats('g1');

    expect(stats.prudentReserve).toBe(600);
    expect(stats.availableFunds).toBeCloseTo(12.34 - 600);
    expect(getOpLog()).toEqual([{op: 'get', path: 'treasury_overviews/g1'}]);
  });

  it('defaults the reserve on the monthly-reset path too', async () => {
    seedTriggerOverview(new Date('2020-01-01T00:00:00.000Z'));

    const stats = await TreasuryModel.getTreasuryStats('g1');

    expect(stats).toMatchObject({monthlyIncome: 0, prudentReserve: 600});
    expect(stats.availableFunds).toBeCloseTo(12.34 - 600);
    expect(getOpLog()).toEqual([{op: 'get', path: 'treasury_overviews/g1'}]);
  });
});

describe('updatePrudentReserve', () => {
  it('writes the reserve and the funds left above it', async () => {
    seedOverview();

    await TreasuryModel.updatePrudentReserve('g1', 750);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'treasury_overviews/g1'},
      {
        op: 'update',
        path: 'treasury_overviews/g1',
        data: {
          prudentReserve: 750,
          availableFunds: 250,
          lastUpdated: {__fv: 'serverTimestamp'},
        },
      },
    ]);
  });

  it('refuses before the overview exists and writes nothing', async () => {
    await expect(TreasuryModel.updatePrudentReserve('g1', 100)).rejects.toThrow(
      'Treasury overview not initialised',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });

  it('refuses a reserve out of range without reading', async () => {
    await expect(
      TreasuryModel.updatePrudentReserve('g1', 10001),
    ).rejects.toThrow('between $0 and $10,000');
    expect(getOpLog()).toEqual([]);
  });

  it('passes a failed write through', async () => {
    seedOverview();
    failNext('update', new Error('denied'));

    await expect(TreasuryModel.updatePrudentReserve('g1', 1)).rejects.toThrow(
      'denied',
    );
  });
});

describe('generateReport', () => {
  it('reads the overview, the transactions before the range, then the range', async () => {
    seedOverview();

    await TreasuryModel.generateReport('g1', START, END);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'treasury_overviews/g1'},
      {
        op: 'getDocs',
        path: 'transactions',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'createdAt', '<', {__ts: START.getTime()}],
          ['orderBy', 'createdAt', 'asc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'transactions',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'createdAt', '>=', {__ts: START.getTime()}],
          ['where', 'createdAt', '<=', {__ts: END.getTime()}],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
    ]);
  });
});

describe('saveReport', () => {
  it('stores the report with Timestamps and its transactions flattened', async () => {
    const saved = await TreasuryModel.saveReport({
      groupId: 'g1',
      startDate: START,
      endDate: END,
      startingBalance: 100,
      endingBalance: 130,
      totalIncome: 40,
      totalExpenses: 10,
      incomeByCategory: {seventh_tradition: 40},
      expensesByCategory: {rent: 10},
      prudentReserve: 600,
      transactions: [
        {
          id: 't1',
          type: 'income',
          amount: 40,
          category: 'seventh_tradition',
          description: 'Basket',
          createdBy: 'u1',
          groupId: 'g1',
          createdAt: START,
        },
      ],
    } as any);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['set', `financial_reports/${saved.id}`],
    ]);
    expect(log[0].data).toEqual({
      groupId: 'g1',
      id: saved.id,
      createdBy: 'u1',
      createdAt: TS,
      startDate: {__ts: START.getTime()},
      endDate: {__ts: END.getTime()},
      startingBalance: 100,
      endingBalance: 130,
      totalIncome: 40,
      totalExpenses: 10,
      incomeByCategory: {seventh_tradition: 40},
      expensesByCategory: {rent: 10},
      prudentReserve: 600,
      transactions: [
        {
          id: 't1',
          type: 'income',
          amount: 40,
          category: 'seventh_tradition',
          description: 'Basket',
          createdBy: 'u1',
          groupId: 'g1',
          createdAt: {__ts: START.getTime()},
        },
      ],
    });
  });

  it('refuses when nobody is signed in', async () => {
    setCurrentUser(null);

    await expect(
      TreasuryModel.saveReport({transactions: []} as any),
    ).rejects.toThrow('No authenticated user');
    expect(getOpLog()).toEqual([]);
  });
});

describe('getSavedReports', () => {
  it('lists the group reports newest first, up to the limit', async () => {
    await TreasuryModel.getSavedReports('g1', 6);

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'financial_reports',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'createdAt', 'desc'],
          ['limit', 6],
        ],
      },
    ]);
  });
});
