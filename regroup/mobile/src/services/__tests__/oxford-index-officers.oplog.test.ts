/**
 * oxford/index.ts officer adapters against the normalized Firebase operation
 * log (meetings, votes, elections, EES and financial records:
 * oxford-index.oplog.test.ts).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 10 Step 1).
 * This file stays byte-identical through the Task 10 migration (group 10d): a
 * mapping mistake in the rewrite fails here instead of being copied into an
 * edited expectation. Assertions are on outcomes and log entries only, never
 * on mock call chains or snapshot shapes.
 */
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../../util/logging', () => ({ logException: jest.fn() }));

import {
  failNext,
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
  seedQuery,
} from '../../../__mocks__/firebase-modular/log';
import {
  createOfficer,
  getActiveOfficers,
  getOfficers,
  removeOfficer,
  renewOfficerTerm,
  updateOfficer,
} from '../oxford';
import { Officer } from '../../entities/oxford';
import { logException } from '../../util/logging';

const OFFICERS = 'houses/h1/officers';
const officer = (fields: Record<string, unknown>) =>
  fields as unknown as Omit<Officer, 'id'> & { houseId: string };

beforeEach(() => {
  resetOpLog();
});

describe('reads', () => {
  // D27: seats are officers/{role}; ids are the role, not auto ids.
  it('getOfficers reads the whole subcollection, doc id winning over a stored id', async () => {
    seedQuery(OFFICERS, [{ id: 'treasurer', role: 'treasurer' }]);
    seedDoc(`${OFFICERS}/president`, { id: 'stale', role: 'president' });

    expect(await getOfficers('h1')).toEqual([
      { id: 'president', role: 'president' },
      { id: 'treasurer', role: 'treasurer' },
    ]);
    expect(getOpLog()).toEqual([{ op: 'getDocs', path: OFFICERS, constraints: [] }]);
  });

  // D27: an old build's auto-id officer doc is not a seat; the rules ignore
  // it, so the app must too, or it shows a second treasurer and enables
  // buttons the rules refuse.
  it('getOfficers and getActiveOfficers ignore docs whose id is not one of the four roles', async () => {
    seedQuery(OFFICERS, [
      { id: 'treasurer', role: 'treasurer', isActive: true },
      { id: 'abc123', role: 'treasurer', isActive: true },
    ]);

    expect((await getOfficers('h1')).map((o) => o.id)).toEqual(['treasurer']);
    expect((await getActiveOfficers('h1')).map((o) => o.id)).toEqual(['treasurer']);
  });

  it('getActiveOfficers filters on isActive == true', async () => {
    seedQuery(OFFICERS, [
      { id: 'president', isActive: true },
      { id: 'secretary', isActive: false },
    ]);

    expect(await getActiveOfficers('h1')).toEqual([{ id: 'president', isActive: true }]);
    expect(getOpLog()).toEqual([
      { op: 'getDocs', path: OFFICERS, constraints: [['where', 'isActive', '==', true]] },
    ]);
  });

  it('getOfficers wraps a failed read', async () => {
    const error = new Error('unavailable');
    failNext('getDocs', error, OFFICERS);

    await expect(getOfficers('h1')).rejects.toThrow('Failed to load officers');
    expect(logException).toHaveBeenCalledWith(error);
  });

  it('getActiveOfficers wraps a failed read', async () => {
    failNext('getDocs', new Error('unavailable'), OFFICERS);
    await expect(getActiveOfficers('h1')).rejects.toThrow('Failed to load active officers');
  });
});

// D27 (OD-10): a seat is officers/{role}, written whole by an owner or
// manager. No query and no deactivate batch: the doc id makes one holder per
// role. Only the rules' allowlisted fields are sent.
describe('createOfficer', () => {
  const ENDS = new Date(2027, 4, 31); // local midnight after termEndDate 2027-05-30

  it('writes the role-keyed seat with the resident, their account and the term end', async () => {
    const result = await createOfficer(
      officer({
        houseId: 'h1',
        role: 'treasurer',
        name: 'Sam Lee',
        guestId: 'g1',
        userId: 'u1',
        isActive: true,
        termStartDate: '2026-12-01',
        termEndDate: '2027-05-30',
        electedAt: '2026-12-01T10:00:00.000Z',
        email: 'not-a-seat-field@example.com',
      }),
    );

    const seat = {
      id: 'treasurer',
      role: 'treasurer',
      houseId: 'h1',
      isActive: true,
      name: 'Sam Lee',
      userId: 'u1',
      guestId: 'g1',
      termStartDate: '2026-12-01',
      termEndDate: '2027-05-30',
      termEndsAt: { __ts: ENDS.getTime() },
      electedAt: '2026-12-01T10:00:00.000Z',
    };
    expect(getOpLog()).toEqual([{ op: 'set', path: `${OFFICERS}/treasurer`, data: seat }]);
    expect(result.id).toBe('treasurer');
  });

  it('replaces the previous holder of the seat', async () => {
    seedDoc(`${OFFICERS}/treasurer`, { role: 'treasurer', userId: 'old', guestId: 'g-old' });

    await createOfficer(
      officer({
        houseId: 'h1',
        role: 'treasurer',
        guestId: 'g1',
        userId: 'u1',
        isActive: true,
        termEndDate: '2027-05-30',
      }),
    );

    expect(readDoc(`${OFFICERS}/treasurer`)).toEqual(
      expect.objectContaining({ userId: 'u1', guestId: 'g1' }),
    );
  });

  it('wraps a failed write', async () => {
    failNext('set', new Error('permission-denied'), `${OFFICERS}/treasurer`);

    await expect(
      createOfficer(officer({ houseId: 'h1', role: 'treasurer', isActive: true })),
    ).rejects.toThrow('Failed to create officer');
    expect(readDoc(`${OFFICERS}/treasurer`)).toBeUndefined();
  });
});

describe('renewOfficerTerm', () => {
  it('sets the new term dates and termEndsAt, local midnight after the end date', async () => {
    seedDoc(`${OFFICERS}/comptroller`, { role: 'comptroller', userId: 'u1' });

    await renewOfficerTerm('h1', 'comptroller', '2027-05-31', '2027-11-26');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: `${OFFICERS}/comptroller`,
        data: {
          termStartDate: '2027-05-31',
          termEndDate: '2027-11-26',
          termEndsAt: { __ts: new Date(2027, 10, 27).getTime() },
        },
      },
    ]);
  });

  it('wraps a failed renewal', async () => {
    failNext('update', new Error('permission-denied'), `${OFFICERS}/comptroller`);
    await expect(renewOfficerTerm('h1', 'comptroller', '2027-05-31', '2027-11-26')).rejects.toThrow(
      'Failed to renew officer term',
    );
  });
});

describe('updateOfficer / removeOfficer', () => {
  it('updateOfficer updates the officer with every given field, houseId included', async () => {
    seedDoc(`${OFFICERS}/o1`, { role: 'treasurer' });

    await updateOfficer('o1', { houseId: 'h1', isActive: false });

    expect(getOpLog()).toEqual([
      { op: 'update', path: `${OFFICERS}/o1`, data: { houseId: 'h1', isActive: false } },
    ]);
  });

  it('updateOfficer refuses without a houseId, before any op', async () => {
    await expect(updateOfficer('o1', { isActive: false })).rejects.toThrow(
      'houseId required to update officer in subcollection',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('updateOfficer wraps a failed update', async () => {
    await expect(updateOfficer('gone', { houseId: 'h1' })).rejects.toThrow(
      'Failed to update officer',
    );
  });

  it('removeOfficer deletes the officer', async () => {
    seedDoc(`${OFFICERS}/o1`, { role: 'treasurer' });

    await removeOfficer('o1', 'h1');

    expect(getOpLog()).toEqual([{ op: 'delete', path: `${OFFICERS}/o1` }]);
    expect(readDoc(`${OFFICERS}/o1`)).toBeUndefined();
  });

  it('removeOfficer refuses without a houseId, before any op', async () => {
    await expect(removeOfficer('o1')).rejects.toThrow(
      'houseId required to remove officer from subcollection',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('removeOfficer wraps a failed delete', async () => {
    failNext('delete', new Error('permission-denied'), `${OFFICERS}/o1`);
    await expect(removeOfficer('o1', 'h1')).rejects.toThrow('Failed to remove officer');
  });
});
