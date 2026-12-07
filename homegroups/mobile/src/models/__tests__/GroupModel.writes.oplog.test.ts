/**
 * GroupModel's group writes and the location search against the normalized
 * Firebase operation log (reads are in GroupModel.oplog, admin requests and
 * grants in GroupModel.admin.oplog).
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
// searchGroupsByLocation names its region; both API shapes report it here.
const mockRegions: unknown[] = [];
jest.mock('@react-native-firebase/functions', () => {
  const harness = require('../../../__mocks__/firebase-modular/functions');
  return {
    ...harness,
    getFunctions: (_app: unknown, region?: string) => {
      mockRegions.push(region);
      return harness.instance;
    },
  };
});
jest.mock('@react-native-firebase/app', () => ({
  getApp: () => ({name: '[DEFAULT]'}),
}));
jest.mock('../../services/firebase/auth', () => ({
  refreshAuthToken: jest.fn(() => Promise.resolve()),
}));
jest.mock('../MeetingModel', () => ({
  MeetingModel: {createBatch: jest.fn(() => Promise.resolve([]))},
}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  readDoc,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {GroupModel} from '../GroupModel';
import {MemberModel} from '../MemberModel';

const SERVER_TS = {__fv: 'serverTimestamp'};
const firestoreHarness = require('../../../__mocks__/firebase-modular/firestore');
const functionsHarness = require('../../../__mocks__/firebase-modular/functions');

beforeEach(() => {
  resetOpLog();
  mockRegions.length = 0;
  firestoreHarness.instance.app.functions = (region: string) => {
    mockRegions.push(region);
    return functionsHarness.instance;
  };
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete firestoreHarness.instance.app.functions;
});

describe('writes', () => {
  it('update writes the converted fields and re-reads the group', async () => {
    seedDoc('groups/g1', {name: 'Old'});

    await GroupModel.update('g1', {name: 'New', publicProfileEnabled: false});

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'groups/g1'],
      ['update', 'groups/g1'],
      ['get', 'groups/g1'],
    ]);
    expect(log[1].data).toEqual({
      name: 'New',
      publicProfileEnabled: false,
      updatedAt: {__ts: expect.any(Number)},
    });
  });

  it('updateGroupInfo merges the info with a server timestamp', async () => {
    seedDoc('groups/g1', {name: 'Old'});

    await GroupModel.updateGroupInfo('g1', {name: 'New', location: 'Hall'});

    expect(getOpLog()[1]).toEqual({
      op: 'update',
      path: 'groups/g1',
      data: {name: 'New', location: 'Hall', updatedAt: SERVER_TS},
    });
  });

  it('deleteGroup unlinks every member in one batch, then deletes the group', async () => {
    seedDoc('groups/g1', {name: 'G'});
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1'});
    seedDoc('members/g1_u2', {groupId: 'g1', userId: 'u2'});
    seedDoc('users/u1', {homeGroups: ['g1']});
    seedDoc('users/u2', {homeGroups: ['g1']});

    await GroupModel.deleteGroup('g1');

    const unlink = {
      homeGroups: {__fv: 'arrayRemove', items: ['g1']},
      updatedAt: SERVER_TS,
    };
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'groupId', '==', 'g1']],
      },
      {op: 'batch.update', path: 'users/u1', data: unlink},
      {op: 'batch.update', path: 'users/u2', data: unlink},
      {op: 'batch.commit', path: ''},
      {op: 'delete', path: 'groups/g1'},
    ]);
    expect(readDoc('groups/g1')).toBeUndefined();
  });

  it('completeDonation bumps the treasury and completes the donation', async () => {
    seedDoc('groups/g1', {name: 'G'});
    seedDoc('groups/g1/donations/d1', {status: 'pending'});

    await GroupModel.completeDonation('g1', 25, 'd1');

    expect(getOpLog().slice(0, 3)).toEqual([
      {op: 'get', path: 'groups/g1/donations/d1'},
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          'treasury.balance': {__fv: 'increment', n: 25},
          'treasury.monthlyIncome': {__fv: 'increment', n: 25},
          'treasury.summary.monthlyIncome': {__fv: 'increment', n: 25},
          'treasury.summary.lastUpdated': SERVER_TS,
        },
      },
      {
        op: 'update',
        path: 'groups/g1/donations/d1',
        data: {status: 'completed', completedAt: SERVER_TS},
      },
    ]);
  });

  it('createFromMeeting adds the group, its admin member and links the meeting', async () => {
    // MemberModel.addMember's own writes are pinned in MemberModel.oplog.
    const addMember = jest
      .spyOn(MemberModel, 'addMember')
      .mockResolvedValue(undefined);
    seedDoc('users/u1', {displayName: 'Pat', homeGroups: []});
    seedDoc('meetings/m1', {name: 'Noon'});

    const group = await GroupModel.createFromMeeting({
      id: 'm1',
      name: 'Noon',
      location: 'Hall',
    } as any);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path.split('/')[0]])).toEqual([
      ['add', 'groups'],
      ['get', 'users'],
      ['get', 'groups'],
      ['update', 'meetings'],
    ]);
    expect(addMember).toHaveBeenCalledWith(
      group.id,
      'u1',
      expect.objectContaining({uid: 'u1'}),
      true,
    );
    expect(log[0].data).toMatchObject({
      name: 'Noon Group',
      admins: ['u1'],
      isClaimed: true,
      memberCount: 1,
      createdAt: {__ts: expect.any(Number)},
    });
    expect(log[3]).toEqual({
      op: 'update',
      path: 'meetings/m1',
      data: {groupId: group.id, updatedAt: SERVER_TS},
    });
  });

  it('addMeetingToGroup checks the group, then sets the meeting groupId', async () => {
    seedDoc('groups/g1', {name: 'G'});
    seedDoc('meetings/m1', {name: 'Noon'});

    await GroupModel.addMeetingToGroup('g1', {id: 'm1'} as any);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'update', path: 'meetings/m1', data: {groupId: 'g1'}},
    ]);
  });
});

describe('searchGroupsByLocation', () => {
  it('calls the callable in us-central1 with lat, lng and radius', async () => {
    seedCall('searchGroupsByLocation', [{id: 'g1'}]);

    const groups = await GroupModel.searchGroupsByLocation(40.1, -75.2, 10);

    expect(groups).toEqual([{id: 'g1'}]);
    expect(mockRegions).toEqual(['us-central1']);
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'searchGroupsByLocation',
        data: {lat: 40.1, lng: -75.2, radius: 10},
      },
    ]);
  });
});
