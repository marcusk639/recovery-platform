/**
 * TreasurerHandoffModel against the normalized Firebase operation log.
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
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {TreasurerHandoffModel} from '../TreasurerHandoffModel';

const HANDOFFS = 'groups/g1/treasurerHandoffs';
const TS = {__ts: expect.any(Number)};
const CREATED = new Date('2026-11-01T00:00:00.000Z');

const seedHandoff = (id: string, fields: Record<string, unknown>) =>
  seedDoc(`${HANDOFFS}/${id}`, {
    groupId: 'g1',
    positionId: 'p1',
    previousTreasurerId: 'u1',
    previousTreasurerName: 'Outgoing',
    newTreasurerId: 'u2',
    newTreasurerName: 'Incoming',
    balanceAtHandoff: 900,
    prudentReserveAtHandoff: 600,
    status: 'pending',
    createdAt: CREATED,
    ...fields,
  });

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Outgoing'});
});

afterEach(() => {
  setCurrentUser(null);
});

describe('initiateHandoff', () => {
  const input = {
    groupId: 'g1',
    positionId: 'p1',
    newTreasurerId: 'u2',
    newTreasurerName: 'Incoming',
    transitionNotes: 'Keys are in the box',
  };

  beforeEach(() => {
    seedDoc('treasury_overviews/g1', {
      groupId: 'g1',
      balance: 900,
      monthlyIncome: 0,
      monthlyExpenses: 0,
      prudentReserve: 600,
      lastUpdated: new Date(),
      lastMonthReset: new Date(),
    });
    seedDoc('groups/g1/servicePositions/p1', {
      groupId: 'g1',
      name: 'Treasurer',
      currentHolderId: 'u1',
      currentHolderName: 'Outgoing',
      createdAt: CREATED,
      updatedAt: CREATED,
    });
  });

  it('snapshots the treasury into a new pending handoff after the checks', async () => {
    const handoff = await TreasurerHandoffModel.initiateHandoff(input as any);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'treasury_overviews/g1'],
      ['getDocs', 'groups/g1/servicePositions'],
      ['getDocs', HANDOFFS],
      ['set', `${HANDOFFS}/${handoff.id}`],
      ['get', `${HANDOFFS}/${handoff.id}`],
    ]);
    expect(log[1].constraints).toEqual([['orderBy', 'name', 'asc']]);
    expect(log[2].constraints).toEqual([
      ['where', 'positionId', '==', 'p1'],
      ['where', 'status', 'in', ['pending', 'accepted']],
    ]);
    expect(log[3].data).toEqual({
      groupId: 'g1',
      positionId: 'p1',
      previousTreasurerId: 'u1',
      previousTreasurerName: 'Outgoing',
      newTreasurerId: 'u2',
      newTreasurerName: 'Incoming',
      balanceAtHandoff: 900,
      prudentReserveAtHandoff: 600,
      transitionNotes: 'Keys are in the box',
      status: 'pending',
      createdAt: TS,
    });
    expect(handoff).toMatchObject({status: 'pending', balanceAtHandoff: 900});
  });

  it('refuses while a pending handoff exists for the position and writes nothing', async () => {
    seedHandoff('h0', {});

    await expect(
      TreasurerHandoffModel.initiateHandoff(input as any),
    ).rejects.toThrow('A pending handoff already exists');
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'getDocs', 'getDocs']);
  });

  it('refuses a caller who does not hold the position', async () => {
    setCurrentUser({uid: 'u9'});

    await expect(
      TreasurerHandoffModel.initiateHandoff(input as any),
    ).rejects.toThrow('Only the current treasurer can initiate a handoff');
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'getDocs']);
  });
});

describe('acceptHandoff and rejectHandoff', () => {
  beforeEach(() => {
    seedHandoff('h1', {});
    setCurrentUser({uid: 'u2'});
  });

  it('accept marks the handoff accepted with a timestamp', async () => {
    const handoff = await TreasurerHandoffModel.acceptHandoff('g1', 'h1');

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', `${HANDOFFS}/h1`],
      ['update', `${HANDOFFS}/h1`],
      ['get', `${HANDOFFS}/h1`],
    ]);
    expect(log[1].data).toEqual({status: 'accepted', acceptedAt: TS});
    expect(handoff.status).toBe('accepted');
  });

  it('reject records the reason', async () => {
    await TreasurerHandoffModel.rejectHandoff('g1', 'h1', 'Not ready');

    expect(getOpLog()[1]).toEqual({
      op: 'update',
      path: `${HANDOFFS}/h1`,
      data: {status: 'rejected', rejectedAt: TS, rejectionReason: 'Not ready'},
    });
  });

  it('accept refuses anyone but the incoming treasurer', async () => {
    setCurrentUser({uid: 'u1'});

    await expect(
      TreasurerHandoffModel.acceptHandoff('g1', 'h1'),
    ).rejects.toThrow('Only the designated new treasurer');
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});

describe('completeHandoff', () => {
  // lastHandoffId lets the servicePositions rule check this batch completes the
  // caller's accepted handoff, so a treasurer who isn't a group admin can complete it.
  it('moves the position to the new treasurer in one batch with the handoff', async () => {
    seedHandoff('h1', {status: 'accepted'});
    seedDoc('groups/g1/servicePositions/p1', {
      groupId: 'g1',
      name: 'Treasurer',
      currentHolderId: 'u1',
    });

    const handoff = await TreasurerHandoffModel.completeHandoff('g1', 'h1');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${HANDOFFS}/h1`},
      {
        op: 'batch.update',
        path: `${HANDOFFS}/h1`,
        data: {status: 'completed', completedAt: TS},
      },
      {
        op: 'batch.update',
        path: 'groups/g1/servicePositions/p1',
        data: {
          currentHolderId: 'u2',
          currentHolderName: 'Incoming',
          termStartDate: TS,
          updatedAt: TS,
          lastHandoffId: 'h1',
        },
      },
      {op: 'batch.commit', path: ''},
      {op: 'get', path: `${HANDOFFS}/h1`},
    ]);
    expect(handoff.status).toBe('completed');
    expect(readDoc('groups/g1/servicePositions/p1')).toMatchObject({
      currentHolderId: 'u2',
    });
  });

  it('refuses before the new treasurer has accepted and writes nothing', async () => {
    seedHandoff('h1', {status: 'pending'});

    await expect(
      TreasurerHandoffModel.completeHandoff('g1', 'h1'),
    ).rejects.toThrow('Cannot complete a handoff with status: pending');
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});

describe('cancelHandoff', () => {
  it('marks the handoff cancelled', async () => {
    seedHandoff('h1', {});

    await TreasurerHandoffModel.cancelHandoff('g1', 'h1');

    expect(getOpLog().map(e => [e.op, e.path, e.data])).toEqual([
      ['get', `${HANDOFFS}/h1`, undefined],
      ['update', `${HANDOFFS}/h1`, {status: 'cancelled', cancelledAt: TS}],
      ['get', `${HANDOFFS}/h1`, undefined],
    ]);
  });

  it('refuses a completed handoff', async () => {
    seedHandoff('h1', {status: 'completed'});

    await expect(
      TreasurerHandoffModel.cancelHandoff('g1', 'h1'),
    ).rejects.toThrow('Cannot cancel a completed handoff');
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});

describe('reads', () => {
  it('getHandoffById returns null for a missing handoff', async () => {
    await expect(
      TreasurerHandoffModel.getHandoffById('g1', 'nope'),
    ).resolves.toBeNull();
    expect(getOpLog()).toEqual([{op: 'get', path: `${HANDOFFS}/nope`}]);
  });

  it('getHandoffHistory lists the group newest first', async () => {
    seedHandoff('h1', {});

    const list = await TreasurerHandoffModel.getHandoffHistory('g1');

    expect(list.map(h => h.id)).toEqual(['h1']);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: HANDOFFS,
        constraints: [['orderBy', 'createdAt', 'desc']],
      },
    ]);
  });

  it('pending and accepted handoffs for a user query every group', async () => {
    seedHandoff('h1', {});

    const pending = await TreasurerHandoffModel.getPendingHandoffsForUser('u2');
    await TreasurerHandoffModel.getAcceptedHandoffsForUser('u1');

    expect(pending.map(h => h.id)).toEqual(['h1']);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'treasurerHandoffs',
        constraints: [
          ['where', 'newTreasurerId', '==', 'u2'],
          ['where', 'status', '==', 'pending'],
        ],
      },
      {
        op: 'getDocs',
        path: 'treasurerHandoffs',
        constraints: [
          ['where', 'previousTreasurerId', '==', 'u1'],
          ['where', 'status', '==', 'accepted'],
        ],
      },
    ]);
  });
});
