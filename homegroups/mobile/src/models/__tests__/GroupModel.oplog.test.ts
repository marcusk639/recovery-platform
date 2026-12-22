/**
 * GroupModel's group reads against the normalized Firebase operation log
 * (writes are in GroupModel.writes.oplog, admin requests and grants in
 * GroupModel.admin.oplog).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after GroupModel moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../../services/firebase/auth', () => ({
  refreshAuthToken: jest.fn(() => Promise.resolve()),
}));
jest.mock('../MeetingModel', () => ({
  MeetingModel: {createBatch: jest.fn(() => Promise.resolve([]))},
}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {GroupModel} from '../GroupModel';

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reads', () => {
  it('getById reads the group and returns null for a missing one', async () => {
    seedDoc('groups/g1', {name: 'Tuesday', admins: ['u9']});

    expect((await GroupModel.getById('g1'))?.name).toBe('Tuesday');
    expect(await GroupModel.getById('gx')).toBeNull();
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/gx'},
    ]);
  });

  it('getRecentGroups orders by createdAt descending with the limit', async () => {
    await GroupModel.getRecentGroups(5);

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'groups',
        constraints: [
          ['orderBy', 'createdAt', 'desc'],
          ['limit', 5],
        ],
      },
    ]);
  });

  it('searchGroups runs one name-prefix query per casing variant', async () => {
    seedDoc('groups/g1', {name: 'tuesday night'});

    await GroupModel.searchGroups('TUEsday', 3);

    expect(getOpLog().map(e => e.constraints)).toEqual([
      [
        ['orderBy', 'name'],
        ['startAt', 'TUEsday'],
        ['endAt', 'TUEsday'],
        ['limit', 3],
      ],
      [
        ['orderBy', 'name'],
        ['startAt', 'tuesday'],
        ['endAt', 'tuesday'],
        ['limit', 3],
      ],
      [
        ['orderBy', 'name'],
        ['startAt', 'Tuesday'],
        ['endAt', 'Tuesday'],
        ['limit', 2],
      ],
    ]);
  });

  it('getUserGroups reads memberships, each group, then meetings in chunks', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1'});
    seedDoc('members/g2_u1', {groupId: 'g2', userId: 'u1'});
    seedDoc('groups/g1', {name: 'B'});
    seedDoc('meetings/m1', {groupId: 'g1', name: 'Noon'});

    const groups = await GroupModel.getUserGroups('u1');

    expect(groups.map(g => [g.id, g.meetings.length])).toEqual([['g1', 1]]);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'userId', '==', 'u1']],
      },
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g2'},
      {
        op: 'getDocs',
        path: 'meetings',
        constraints: [['where', 'groupId', 'in', ['g1', 'g2']]],
      },
    ]);
  });

  it('getGroupMilestones queries members with a sobriety date', async () => {
    await GroupModel.getGroupMilestones('g1');

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'members',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'sobrietyDate', '!=', null],
        ],
      },
    ]);
  });

  it('getGroupAdmins reads the group, then its members', async () => {
    seedDoc('groups/g1', {admins: ['u2']});
    seedDoc('members/g1_u2', {groupId: 'g1', userId: 'u2'});

    const admins = await GroupModel.getGroupAdmins('g1');

    expect(admins.map(a => a.userId)).toEqual(['u2']);
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'groupId', '==', 'g1']],
      },
    ]);
  });

  it('isGroupClaimed reads the group', async () => {
    seedDoc('groups/g1', {isClaimed: true});

    expect(await GroupModel.isGroupClaimed('g1')).toBe(true);
    expect(getOpLog()).toEqual([{op: 'get', path: 'groups/g1'}]);
  });
});
