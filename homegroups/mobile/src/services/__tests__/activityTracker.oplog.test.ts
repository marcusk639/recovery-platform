/**
 * The admin-activity tracker (behind admin-request escalation) against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after the tracker moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {
  getAdminActivityStatus,
  getMostActiveAdminStatus,
  trackActivity,
  trackLogin,
} from '../activityTracker';

const TS = {__ts: expect.any(Number)};
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => Timestamp.fromMillis(Date.now() - n * DAY);

beforeEach(() => {
  resetOpLog();
  seedDoc('users/u1', {displayName: 'Pat'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('trackActivity', () => {
  it('stamps the user and the admin entry in the group', async () => {
    seedDoc('groups/g1', {
      admins: ['u1', 'u2'],
      adminDetails: [{uid: 'u2', lastActiveAt: daysAgo(3)}],
    });

    await trackActivity('u1', 'member_managed', 'g1');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          lastActivityAt: TS,
          updatedAt: TS,
          'activityLog.lastGroupAction': TS,
        },
      },
      {op: 'get', path: 'groups/g1'},
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          adminDetails: [
            {uid: 'u2', lastActiveAt: TS},
            {
              uid: 'u1',
              addedAt: TS,
              lastActiveAt: TS,
              activityStatus: 'active',
            },
          ],
          updatedAt: TS,
        },
      },
    ]);
  });

  it('only stamps the user for a chat message', async () => {
    await trackActivity('u1', 'chat_message', 'g1');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          lastActivityAt: TS,
          updatedAt: TS,
          'activityLog.lastChatMessage': TS,
        },
      },
    ]);
  });

  it('swallows a failed write', async () => {
    failNext('update', new Error('denied'), 'users/u1');

    await expect(trackActivity('u1', 'login')).resolves.toBeUndefined();
    expect(readDoc('users/u1')).toEqual({displayName: 'Pat'});
  });
});

it('trackLogin stamps the signed-in user and does nothing signed out', async () => {
  setCurrentUser({uid: 'u1'});
  await trackLogin();
  setCurrentUser(null);
  await trackLogin();

  expect(getOpLog()).toEqual([
    {
      op: 'update',
      path: 'users/u1',
      data: {lastActivityAt: TS, updatedAt: TS, lastLoginAt: TS},
    },
  ]);
});

describe('admin status', () => {
  it('uses adminDetails, else the admin user doc', async () => {
    seedDoc('groups/g1', {
      admins: ['u1', 'u2'],
      adminDetails: [{uid: 'u2', lastActiveAt: daysAgo(45)}],
    });
    seedDoc('users/u1', {lastActivityAt: daysAgo(70)});

    const most = await getMostActiveAdminStatus('g1');

    expect(most).toEqual({
      mostActiveAdmin: {uid: 'u2', status: 'inactive'},
      allAdminsStatus: 'inactive',
      inactivityDays: 45,
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'users/u1'},
    ]);
  });

  it('treats a missing group as dormant', async () => {
    expect((await getAdminActivityStatus('gx', 'u1')).status).toBe('dormant');
    expect(getOpLog()).toEqual([{op: 'get', path: 'groups/gx'}]);
  });
});
