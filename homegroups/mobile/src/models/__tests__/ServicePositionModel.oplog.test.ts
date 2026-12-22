/**
 * ServicePositionModel against the normalized Firebase operation log,
 * including the group-admin check in front of every write.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after the model moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../MeetingModel', () => ({MeetingModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {ServicePositionModel} from '../ServicePositionModel';

const POSITIONS = 'groups/g1/servicePositions';
const adminCheck = [
  {op: 'get', path: 'groups/g1'},
  {op: 'get', path: 'members/g1_u1'},
];
const start = new Date('2026-01-01T00:00:00.000Z');

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  seedDoc('groups/g1', {admins: ['u1']});
  seedDoc(`${POSITIONS}/p1`, {
    groupId: 'g1',
    name: 'GSR',
    createdAt: Timestamp.fromDate(start),
    updatedAt: Timestamp.fromDate(start),
  });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('getPositionsForGroup orders by name', async () => {
  expect(await ServicePositionModel.getPositionsForGroup('g1')).toHaveLength(1);
  expect(getOpLog()).toEqual([
    {op: 'getDocs', path: POSITIONS, constraints: [['orderBy', 'name', 'asc']]},
  ]);
});

it('createPosition checks admin, sets a new doc and reads it back', async () => {
  await ServicePositionModel.createPosition('g1', {
    name: 'Secretary',
    termStartDate: start,
  });

  const log = getOpLog();
  expect(log.slice(0, 2)).toEqual(adminCheck);
  expect(log.slice(2).map(e => e.op)).toEqual(['set', 'get']);
  expect(log[2].path).toMatch(new RegExp(`^${POSITIONS}/`));
  expect(log[2].data).toEqual({
    groupId: 'g1',
    name: 'Secretary',
    description: '',
    commitmentLength: null,
    currentHolderId: null,
    currentHolderName: null,
    termStartDate: {__ts: start.getTime()},
    termEndDate: null,
    createdAt: {__ts: expect.any(Number)},
    updatedAt: {__ts: expect.any(Number)},
  });
});

it('updatePosition assigns a holder and reads the position back', async () => {
  await ServicePositionModel.updatePosition('g1', 'p1', {
    currentHolderId: 'u2',
    currentHolderName: 'Sam',
    termEndDate: null,
  });

  expect(getOpLog().slice(2)).toEqual([
    {
      op: 'update',
      path: `${POSITIONS}/p1`,
      data: {
        updatedAt: {__ts: expect.any(Number)},
        currentHolderId: 'u2',
        currentHolderName: 'Sam',
        termEndDate: null,
      },
    },
    {op: 'get', path: `${POSITIONS}/p1`},
  ]);
});

it('deletePosition checks admin, then deletes', async () => {
  await ServicePositionModel.deletePosition('g1', 'p1');

  expect(getOpLog()).toEqual([
    ...adminCheck,
    {op: 'delete', path: `${POSITIONS}/p1`},
  ]);
});

it('refuses every write to a non-admin and writes nothing', async () => {
  setCurrentUser({uid: 'u2'});

  await expect(
    ServicePositionModel.createPosition('g1', {name: 'X'}),
  ).rejects.toThrow('Permission denied: Only admins can create positions.');
  await expect(
    ServicePositionModel.updatePosition('g1', 'p1', {name: 'X'}),
  ).rejects.toThrow('Permission denied: Only admins can update positions.');
  await expect(ServicePositionModel.deletePosition('g1', 'p1')).rejects.toThrow(
    'Permission denied: Only admins can delete positions.',
  );
  expect(getOpLog().every(e => e.op === 'get')).toBe(true);
});
