/**
 * guest.tsx against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 2). This file
 * stays byte-identical from Task 2 to the end of Task 10, the modular Firebase
 * migration: a mapping mistake in the rewrite fails here instead of being
 * copied into an edited expectation. Assertions are on outcomes and log
 * entries only, never on mock call chains or snapshot shapes.
 */
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);

import {
  failNext,
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import { createGuest, customizePhase, deleteGuest, dischargeGuest, updateGuest } from '../guest';
import { guestMoneyUpdate, guestToFormValues } from '../../screens/GuestUpdate/guestFormValues';

const ISO = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

function firestoreError(code: string): Error {
  return Object.assign(new Error(`[firestore/${code}]`), { code });
}

beforeEach(() => {
  resetOpLog();
});

describe('updateGuest', () => {
  it('throws when the guest does not exist and writes nothing', async () => {
    await expect(updateGuest({}, { id: 'missing', status: 'active' } as any)).rejects.toThrow(
      'Guest missing not found',
    );

    expect(getOpLog()).toEqual([{ op: 'tx.get', path: 'guests/missing' }]);
  });

  it('reads then updates in one transaction, version = current + 1', async () => {
    seedDoc('guests/g1', { id: 'g1', houseId: 'h1', rentOwed: 500, version: 4 });

    const result = await updateGuest({}, { id: 'g1', status: 'active' } as any);

    const merged = {
      id: 'g1',
      houseId: 'h1',
      rentOwed: 500,
      version: 5,
      status: 'active',
      isAdmin: false,
      infoEntered: false,
      hasJob: false,
      updatedAt: ISO,
    };
    expect(result).toEqual(merged);
    expect(getOpLog()).toEqual([
      { op: 'tx.get', path: 'guests/g1' },
      { op: 'tx.update', path: 'guests/g1', data: merged },
    ]);
    expect(readDoc('guests/g1')).toEqual(expect.objectContaining({ version: 5, status: 'active' }));
  });

  it('starts version at 1 when the stored guest has none', async () => {
    seedDoc('guests/g1', { id: 'g1' });

    const result = await updateGuest({}, { id: 'g1' } as any);

    expect(result.version).toBe(1);
  });

  it('keeps a payment that landed while the balance form was open (#198)', async () => {
    // The form opened at $300. A $150 payment lands, so the doc holds $150.
    const opened = { id: 'g3', houseId: 'h1', rentOwed: 30000, choreFees: 0 } as any;
    seedDoc('guests/g3', { ...opened, rentOwed: 15000 });
    const edit = guestMoneyUpdate(opened, { ...guestToFormValues(opened), rentOwed: '250' });
    if (!edit.ok) throw new Error('expected a readable edit');

    // The save is refused, so the operator sees the new balance and decides.
    await expect(
      updateGuest(opened, edit.payload, 3, edit.authoritativeFields, edit.moneyEdits),
    ).rejects.toMatchObject({ kind: 'balance-changed', currentCents: 15000 });
    expect(readDoc('guests/g3')?.rentOwed).toBe(15000);
  });

  it('applies two staff corrections to the same figure once, not twice (review)', async () => {
    const opened = { id: 'g4', houseId: 'h1', rentOwed: 30000, choreFees: 0 } as any;
    seedDoc('guests/g4', opened);
    const edit = guestMoneyUpdate(opened, { ...guestToFormValues(opened), rentOwed: '250' });
    if (!edit.ok) throw new Error('expected a readable edit');

    await updateGuest(opened, edit.payload, 3, [], edit.moneyEdits);
    await expect(updateGuest(opened, edit.payload, 3, [], edit.moneyEdits)).rejects.toMatchObject({
      kind: 'balance-changed',
    });
    expect(readDoc('guests/g4')?.rentOwed).toBe(25000);
  });

  it('ignores a rentOwed it is sent, and applies an edit to the stored balance (#198)', async () => {
    seedDoc('guests/g1', { id: 'g1', rentOwed: 500 });
    expect((await updateGuest({}, { id: 'g1', rentOwed: 900 } as any)).rentOwed).toBe(500);

    seedDoc('guests/g2', { id: 'g2', rentOwed: 500 });
    const lowered = await updateGuest({}, { id: 'g2' } as any, 3, [], {
      rentOwed: { from: 500, to: 300 },
    });
    expect(lowered.rentOwed).toBe(300);
    expect(readDoc('guests/g2')?.rentOwed).toBe(300);
  });

  it('unions supporters and ORs the boolean flags with the stored guest', async () => {
    seedDoc('guests/g1', { id: 'g1', supporters: ['a'], isAdmin: true });

    const result = await updateGuest({}, { id: 'g1', supporters: ['b'], isAdmin: false } as any);

    expect(result.supporters).toEqual(['a', 'b']);
    expect(result.isAdmin).toBe(true);
  });

  it('retries on aborted, then succeeds', async () => {
    seedDoc('guests/g1', { id: 'g1', version: 1 });
    failNext('tx.get', firestoreError('aborted'), 'guests/g1');

    const result = await updateGuest({}, { id: 'g1' } as any);

    expect(result.version).toBe(2);
    expect(getOpLog().map((e) => e.op)).toEqual(['tx.get', 'tx.get', 'tx.update']);
  });

  it('retries on failed-precondition, then succeeds', async () => {
    seedDoc('guests/g1', { id: 'g1', version: 1 });
    failNext('tx.get', firestoreError('failed-precondition'), 'guests/g1');

    await updateGuest({}, { id: 'g1' } as any);

    expect(getOpLog().map((e) => e.op)).toEqual(['tx.get', 'tx.get', 'tx.update']);
  });

  it('gives up after retryCount contention failures with the last error', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('tx.get', firestoreError('aborted'), 'guests/g1');
    failNext('tx.get', firestoreError('aborted'), 'guests/g1');

    await expect(updateGuest({}, { id: 'g1' } as any, 2)).rejects.toMatchObject({
      code: 'aborted',
    });

    expect(getOpLog().map((e) => e.op)).toEqual(['tx.get', 'tx.get']);
  });

  it('does not retry other errors', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('tx.get', firestoreError('permission-denied'), 'guests/g1');

    await expect(updateGuest({}, { id: 'g1' } as any)).rejects.toMatchObject({
      code: 'permission-denied',
    });

    expect(getOpLog()).toEqual([{ op: 'tx.get', path: 'guests/g1' }]);
  });

  it('refuses an update without an id before reading', async () => {
    await expect(updateGuest({}, {} as any)).rejects.toThrow('Guest must have an id for update');
    expect(getOpLog()).toEqual([]);
  });
});

// M7 (2026-12-15): the server counts a house's active residents
// (houses/{houseId}.currentCapacity, functions onGuestWrite); the app never
// writes the count.
describe('createGuest', () => {
  it('writes only the guest doc: no house read, no capacity write', async () => {
    seedDoc('houses/h1', { id: 'h1', currentCapacity: 2 });
    const guest = { id: 'g9', houseId: 'h1', status: 'active' } as any;

    await createGuest(guest);

    expect(getOpLog()).toEqual([{ op: 'set', path: 'guests/g9', data: guest }]);
    expect(readDoc('houses/h1')).toEqual({ id: 'h1', currentCapacity: 2 });
  });
});

describe('deleteGuest', () => {
  it('deletes, archives and frees the bed in one batch, leaving the count to the server', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    seedDoc('houses/h1', { id: 'h1' });
    const guest = { id: 'g1', houseId: 'h1' } as any;
    const house = {
      id: 'h1',
      currentCapacity: 3,
      phases: { g1: { name: 'g1' }, other: { name: 'other' } },
      rooms: {
        r1: {
          id: 'r1',
          beds: { b1: { id: 'b1', guestId: 'g1' }, b2: { id: 'b2', guestId: 'g2' } },
        },
      },
    } as any;

    const result = await deleteGuest(guest, house);

    const updatedHouse = {
      id: 'h1',
      currentCapacity: 3,
      phases: { other: { name: 'other' } },
      rooms: {
        r1: {
          id: 'r1',
          beds: { b1: { id: 'b1', guestId: null }, b2: { id: 'b2', guestId: 'g2' } },
        },
      },
    };
    expect(result).toEqual({ house: updatedHouse, guest });
    expect(getOpLog()).toEqual([
      { op: 'batch.delete', path: 'guests/g1' },
      { op: 'batch.set', path: 'guest-archive/g1', data: guest },
      { op: 'batch.update', path: 'houses/h1', data: { ...updatedHouse, currentCapacity: undefined } },
      { op: 'batch.commit', path: '' },
    ]);
    expect(readDoc('guests/g1')).toBeUndefined();
    expect(readDoc('guest-archive/g1')).toEqual(guest);
  });
});

describe('customizePhase', () => {
  it('updates only phase and updatedAt on the guest, and the whole house', async () => {
    seedDoc('guests/g1', { id: 'g1', firstName: 'kept' });
    seedDoc('houses/h1', { id: 'h1' });
    const house = { id: 'h1', phases: { p: { name: 'p' } } } as any;

    await customizePhase({ id: 'g1', phase: 'p', firstName: 'stale' } as any, house);

    expect(getOpLog()).toEqual([
      { op: 'batch.update', path: 'guests/g1', data: { phase: 'p', updatedAt: ISO } },
      { op: 'batch.update', path: 'houses/h1', data: house },
      { op: 'batch.commit', path: '' },
    ]);
    expect(readDoc('guests/g1')?.firstName).toBe('kept');
  });
});

describe('dischargeGuest', () => {
  it('marks the guest discharged, then revokes their house claims', async () => {
    seedDoc('guests/g1', { id: 'g1', userId: 'u1', status: 'active' });

    await dischargeGuest('g1', '2026-10-01', 'moved out');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'guests/g1',
        data: {
          status: 'discharged',
          moveOutDate: '2026-10-01',
          dischargeNotes: 'moved out',
          updatedAt: { __fv: 'serverTimestamp' },
        },
      },
      { op: 'get', path: 'guests/g1' },
      {
        op: 'call',
        path: 'removePrivilegesForGuests',
        data: {
          role: 'guest',
          guests: [
            {
              id: 'g1',
              userId: 'u1',
              status: 'discharged',
              moveOutDate: '2026-10-01',
              dischargeNotes: 'moved out',
              updatedAt: { __serverTimestamp: true },
            },
          ],
        },
      },
    ]);
  });

  it('omits dischargeNotes when there are none', async () => {
    seedDoc('guests/g1', { id: 'g1' });

    await dischargeGuest('g1', '2026-10-01');

    expect(getOpLog()[0].data).toEqual({
      status: 'discharged',
      moveOutDate: '2026-10-01',
      updatedAt: { __fv: 'serverTimestamp' },
    });
  });

  it('reports a failed discharge write without revoking anything', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('update', firestoreError('unavailable'), 'guests/g1');

    await expect(dischargeGuest('g1', '2026-10-01')).rejects.toThrow(
      'Failed to discharge resident',
    );

    expect(getOpLog().map((e) => e.op)).toEqual(['update']);
  });

  it('reports a failed claim revocation after the discharge write', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('call', new Error('internal'), 'removePrivilegesForGuests');

    await expect(dischargeGuest('g1', '2026-10-01')).rejects.toThrow(
      'house access could not be revoked',
    );

    expect(readDoc('guests/g1')?.status).toBe('discharged');
  });

  it('says a refused discharge is not worth retrying (#221)', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('update', firestoreError('permission-denied'), 'guests/g1');

    await expect(dischargeGuest('g1', '2026-10-01')).rejects.toMatchObject({
      kind: 'refused',
      message: "You can't discharge this resident. A manager or the owner can.",
    });
  });

  it('marks a revocation failure as a discharge that happened (#221)', async () => {
    seedDoc('guests/g1', { id: 'g1' });
    failNext('call', new Error('internal'), 'removePrivilegesForGuests');

    await expect(dischargeGuest('g1', '2026-10-01')).rejects.toMatchObject({
      kind: 'access-not-revoked',
    });
  });
});
