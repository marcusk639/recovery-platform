/**
 * GroupModel's admin requests and admin grants (with the admin-activity reads
 * behind the request escalation) against the normalized Firebase operation
 * log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after GroupModel moves to the modular API. Authorization
 * behaviour is pinned as it is, not changed.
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
jest.mock('../MeetingModel', () => ({MeetingModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {GroupModel} from '../GroupModel';

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => Timestamp.fromMillis(Date.now() - n * DAY);
const TS = {__ts: expect.any(Number)};
const flush = () => new Promise(resolve => setImmediate(resolve));

const signIn = (uid: string, superAdmin = false) =>
  setCurrentUser({
    uid,
    displayName: 'Pat',
    getIdTokenResult: async () => ({claims: {superAdmin}}),
  });

beforeEach(() => {
  resetOpLog();
  signIn('u1');
  seedDoc('users/u1', {displayName: 'Pat'});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('requestAdminAccess', () => {
  it('claims an admin-less group in a transaction', async () => {
    seedDoc('groups/g1', {admins: []});

    const result = await GroupModel.requestAdminAccess('g1', 'hi');

    expect(result).toEqual({
      escalationLevel: 'instant',
      adminActivityStatus: 'dormant',
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'users/u1'},
      {op: 'tx.get', path: 'groups/g1'},
      {
        op: 'tx.update',
        path: 'groups/g1',
        data: {
          admins: {__fv: 'arrayUnion', items: ['u1']},
          adminUids: {__fv: 'arrayUnion', items: ['u1']},
          adminDetails: {
            __fv: 'arrayUnion',
            items: [
              {
                uid: 'u1',
                addedAt: TS,
                lastActiveAt: TS,
                activityStatus: 'active',
              },
            ],
          },
          isClaimed: true,
          updatedAt: TS,
        },
      },
      {
        op: 'tx.update',
        path: 'users/u1',
        data: {adminGroups: {__fv: 'arrayUnion', items: ['g1']}, updatedAt: TS},
      },
    ]);
  });

  it('files a timed request when every admin is inactive', async () => {
    seedDoc('groups/g1', {
      admins: ['u2'],
      adminDetails: [{uid: 'u2', lastActiveAt: daysAgo(45)}],
    });

    const result = await GroupModel.requestAdminAccess('g1', 'hi');

    expect(result.escalationLevel).toBe('timed');
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'users/u1'},
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g1'},
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          pendingAdminRequests: {
            __fv: 'arrayUnion',
            items: [
              {
                uid: 'u1',
                requestedAt: TS,
                message: 'hi',
                requesterName: 'Pat',
                escalationLevel: 'timed',
                autoApproveAt: TS,
                notificationsSent: 0,
              },
            ],
          },
          updatedAt: TS,
        },
      },
    ]);
  });

  it('files a normal request, falling back to the admin user doc', async () => {
    seedDoc('groups/g1', {admins: ['u2']});
    seedDoc('users/u2', {lastActivityAt: daysAgo(1)});

    const result = await GroupModel.requestAdminAccess('g1');

    expect(result.escalationLevel).toBe('normal');
    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'groups/g1'],
      ['get', 'users/u1'],
      ['get', 'groups/g1'],
      ['get', 'groups/g1'],
      ['get', 'users/u2'],
      ['update', 'groups/g1'],
    ]);
    expect((log[5].data as any).pendingAdminRequests.items[0]).toMatchObject({
      message: '',
      escalationLevel: 'normal',
      autoApproveAt: null,
    });
  });

  it('refuses an existing admin, a pending requester and a signed-out user', async () => {
    seedDoc('groups/g1', {
      admins: ['u1'],
      pendingAdminRequests: [],
    });
    await expect(GroupModel.requestAdminAccess('g1')).rejects.toThrow(
      'You are already an admin of this group',
    );

    seedDoc('groups/g2', {
      admins: ['u2'],
      pendingAdminRequests: [{uid: 'u1', requestedAt: daysAgo(1)}],
    });
    await expect(GroupModel.requestAdminAccess('g2')).rejects.toThrow(
      'You already have a pending request for this group',
    );

    setCurrentUser(null);
    await expect(GroupModel.requestAdminAccess('g1')).rejects.toThrow(
      'You must be logged in to request admin access',
    );
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g2'},
    ]);
  });
});

describe('approve / deny', () => {
  const pending = [
    {uid: 'u3', requestedAt: daysAgo(1), message: 'm'},
    {uid: 'u4', requestedAt: daysAgo(2), message: 'n'},
  ];

  beforeEach(() => {
    seedDoc('groups/g1', {admins: ['u1'], pendingAdminRequests: pending});
    seedDoc('members/g1_u1', {isAdmin: true});
    seedDoc('members/g1_u3', {isAdmin: false});
  });

  it('approve grants admin in a transaction, syncs the member and notifies', async () => {
    await GroupModel.approveAdminRequest('g1', 'u3');
    await flush();

    const log = getOpLog();
    expect(log.slice(0, 8)).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'members/g1_u1'},
      {op: 'get', path: 'groups/g1'},
      {
        op: 'tx.update',
        path: 'groups/g1',
        data: {
          pendingAdminRequests: [{uid: 'u4', requestedAt: TS, message: 'n'}],
          admins: {__fv: 'arrayUnion', items: ['u3']},
          isClaimed: true,
        },
      },
      {op: 'get', path: 'members/g1_u3'},
      {op: 'update', path: 'members/g1_u3', data: {isAdmin: true}},
      {
        op: 'call',
        path: 'notifyAdminRequestResult',
        data: {groupId: 'g1', requesterId: 'u3', approved: true},
      },
      {
        op: 'update',
        path: 'users/u1',
        data: {
          lastActivityAt: TS,
          updatedAt: TS,
          'activityLog.lastGroupAction': TS,
        },
      },
    ]);
  });

  it('deny drops the request and notifies', async () => {
    await GroupModel.denyAdminRequest('g1', 'u3');
    await flush();

    expect(getOpLog().slice(2, 5)).toEqual([
      {op: 'get', path: 'groups/g1'},
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          pendingAdminRequests: [{uid: 'u4', requestedAt: TS, message: 'n'}],
        },
      },
      {
        op: 'call',
        path: 'notifyAdminRequestResult',
        data: {groupId: 'g1', requesterId: 'u3', approved: false},
      },
    ]);
  });

  it('refuses a non-admin who is not a super admin', async () => {
    signIn('u9');

    await expect(GroupModel.approveAdminRequest('g1', 'u3')).rejects.toThrow(
      'Only group admins can approve requests',
    );
    await expect(GroupModel.denyAdminRequest('g1', 'u3')).rejects.toThrow(
      'Only group admins can deny requests',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'get', 'get', 'get']);
  });
});
