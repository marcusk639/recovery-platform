/**
 * GroupModel's admin check and super-admin grants against the normalized
 * Firebase operation log (admin requests are in GroupModel.admin.oplog).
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
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {GroupModel} from '../GroupModel';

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

describe('isGroupAdmin', () => {
  it('reads the group, then the member doc, and trusts group.admins', async () => {
    seedDoc('groups/g1', {admins: ['u2']});
    seedDoc('members/g1_u2', {isAdmin: false});

    expect(await GroupModel.isGroupAdmin('g1', 'u2')).toBe(true);
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'members/g1_u2'},
    ]);
  });
});

describe('super-admin paths', () => {
  it('assignAdmin adds the admin and syncs the member', async () => {
    signIn('u9', true);
    seedDoc('groups/g1', {admins: []});
    seedDoc('members/g1_u3', {isAdmin: false});

    await GroupModel.assignAdmin('g1', 'u3');

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          admins: {__fv: 'arrayUnion', items: ['u3']},
          isClaimed: true,
          updatedAt: {__fv: 'serverTimestamp'},
        },
      },
      {op: 'get', path: 'members/g1_u3'},
      {op: 'update', path: 'members/g1_u3', data: {isAdmin: true}},
    ]);
  });

  it('getGroupsWithPendingRequests queries non-empty requests', async () => {
    signIn('u9', true);

    await GroupModel.getGroupsWithPendingRequests();

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'groups',
        constraints: [['where', 'pendingAdminRequests', '!=', []]],
      },
    ]);
  });

  it('refuses both to a user without the superAdmin claim', async () => {
    await expect(GroupModel.assignAdmin('g1', 'u3')).rejects.toThrow(
      'Only super admins can directly assign admins',
    );
    await expect(GroupModel.getGroupsWithPendingRequests()).rejects.toThrow(
      'Only super admins can view pending requests',
    );
    expect(getOpLog()).toEqual([]);
  });
});
