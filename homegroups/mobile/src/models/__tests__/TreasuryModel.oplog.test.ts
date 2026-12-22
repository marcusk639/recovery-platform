/**
 * TreasuryModel writes against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 1). This file
 * stays byte-identical until the modular Firebase migration is done (Task 7).
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {TreasuryModel} from '../TreasuryModel';

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

describe('createTransaction', () => {
  it('writes a new transaction with its creator and the chosen date, then reads it back', async () => {
    const created = await TreasuryModel.createTransaction({
      groupId: 'g1',
      type: 'income',
      amount: 25,
      category: 'seventh_tradition',
      description: 'Basket',
      transactionDate: '2026-11-30T12:00:00.000Z',
    } as any);

    const log = getOpLog();
    expect(log.map(e => e.op)).toEqual(['set', 'get']);
    expect(log[0].path).toMatch(/^transactions\/[^/]+$/);
    expect(log[1].path).toBe(log[0].path);
    expect(log[0].data).toMatchObject({
      groupId: 'g1',
      type: 'income',
      amount: 25,
      category: 'seventh_tradition',
      createdBy: 'u1',
      createdAt: {__ts: Date.parse('2026-11-30T12:00:00.000Z')},
    });
    expect(log[0].data).not.toHaveProperty('transactionDate');
    expect(created.amount).toBe(25);
  });

  it('refuses a transaction without a positive amount and writes nothing', async () => {
    await expect(
      TreasuryModel.createTransaction({
        groupId: 'g1',
        type: 'expense',
        amount: 0,
        category: 'rent',
      } as any),
    ).rejects.toThrow('Valid transaction amount is required');
    expect(getOpLog()).toEqual([]);
  });

  it('refuses when nobody is signed in', async () => {
    setCurrentUser(null);
    await expect(
      TreasuryModel.createTransaction({
        groupId: 'g1',
        type: 'income',
        amount: 5,
        category: 'x',
      } as any),
    ).rejects.toThrow('No authenticated user');
    expect(getOpLog()).toEqual([]);
  });
});

describe('updateTransaction', () => {
  it('records the previous amount in the edit history', async () => {
    seedDoc('transactions/t1', {
      groupId: 'g1',
      type: 'expense',
      amount: 40,
      category: 'rent',
      description: 'Room',
    });

    await TreasuryModel.updateTransaction('t1', {amount: 45} as any);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'transactions/t1'],
      ['update', 'transactions/t1'],
      ['get', 'transactions/t1'],
    ]);
    expect(log[1].data).toMatchObject({
      amount: 45,
      updatedBy: 'u1',
      updatedAt: {__ts: expect.any(Number)},
      editHistory: {
        __fv: 'arrayUnion',
        items: [
          {
            editedAt: {__ts: expect.any(Number)},
            editedBy: 'u1',
            previousValues: {amount: 40},
          },
        ],
      },
    });
  });

  it('adds no edit history when nothing tracked changed', async () => {
    seedDoc('transactions/t1', {
      groupId: 'g1',
      type: 'income',
      amount: 10,
      category: 'c',
    });

    await TreasuryModel.updateTransaction('t1', {amount: 10} as any);

    expect(getOpLog()[1].data).not.toHaveProperty('editHistory');
  });

  it('refuses a missing transaction', async () => {
    await expect(
      TreasuryModel.updateTransaction('nope', {amount: 1} as any),
    ).rejects.toThrow('Transaction not found');
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});

describe('deleteTransaction', () => {
  it('deletes an existing transaction', async () => {
    seedDoc('transactions/t1', {groupId: 'g1', amount: 1});

    await TreasuryModel.deleteTransaction('t1');

    expect(getOpLog().map(e => [e.op, e.path])).toEqual([
      ['get', 'transactions/t1'],
      ['delete', 'transactions/t1'],
    ]);
    expect(readDoc('transactions/t1')).toBeUndefined();
  });

  it('refuses a missing transaction and deletes nothing', async () => {
    await expect(TreasuryModel.deleteTransaction('nope')).rejects.toThrow(
      'Transaction not found',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});
