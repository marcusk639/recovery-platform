/**
 * UserModel's uid-keyed reads and writes against the normalized Firebase
 * operation log: getById, favorite meetings, onboarding status, activity and
 * login timestamps, and getActivityInfo.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. Sentinels, Timestamps, dotted field paths and the
 * swallowed failures are pinned as they are.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () => {
  const authMock = require('../../../__mocks__/firebase-modular/auth');
  return {...authMock, firebase: {auth: authMock.default}};
});

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {UserModel} from '../UserModel';

const {Timestamp} = require('../../../__mocks__/firebase-modular/timestamp');

const SERVER_TS = {__fv: 'serverTimestamp'};
const TS = {__ts: expect.any(Number)};

beforeEach(() => {
  resetOpLog();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('getById', () => {
  it('reads users/{uid} and maps it', async () => {
    seedDoc('users/u1', {email: 'pat@example.test', displayName: 'Pat'});

    const user = await UserModel.getById('u1');

    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
    expect(user).toMatchObject({
      uid: 'u1',
      email: 'pat@example.test',
      displayName: 'Pat',
    });
  });

  it('is null for a missing doc and rethrows a failed read', async () => {
    await expect(UserModel.getById('u1')).resolves.toBeNull();
    failNext('get', new Error('offline'), 'users/u1');
    await expect(UserModel.getById('u1')).rejects.toThrow('offline');
  });
});

describe('favorite meetings', () => {
  it('adds with arrayUnion and serverTimestamp, then reads the list back', async () => {
    seedDoc('users/u1', {favoriteMeetings: ['m0']});

    await expect(UserModel.addFavoriteMeeting('u1', 'm1')).resolves.toEqual([
      'm0',
      'm1',
    ]);

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          favoriteMeetings: {__fv: 'arrayUnion', items: ['m1']},
          updatedAt: SERVER_TS,
        },
      },
      {op: 'get', path: 'users/u1'},
    ]);
  });

  it('removes with arrayRemove and serverTimestamp, then reads the list back', async () => {
    seedDoc('users/u1', {favoriteMeetings: ['m0', 'm1']});

    await expect(UserModel.removeFavoriteMeeting('u1', 'm0')).resolves.toEqual([
      'm1',
    ]);

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          favoriteMeetings: {__fv: 'arrayRemove', items: ['m0']},
          updatedAt: SERVER_TS,
        },
      },
      {op: 'get', path: 'users/u1'},
    ]);
  });

  it('rethrows a failed write without reading', async () => {
    failNext('update', new Error('denied'), 'users/u1');
    await expect(UserModel.addFavoriteMeeting('u1', 'm1')).rejects.toThrow(
      'denied',
    );
    failNext('update', new Error('denied'), 'users/u1');
    await expect(UserModel.removeFavoriteMeeting('u1', 'm1')).rejects.toThrow(
      'denied',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['update', 'update']);
  });
});

describe('onboarding', () => {
  it('reads the status, completedAt as millis', async () => {
    seedDoc('users/u1', {
      onboardingComplete: true,
      onboardingData: {
        intent: 'find',
        action: 'create',
        completedAt: Timestamp.fromMillis(1700000000123),
      },
    });

    await expect(UserModel.getOnboardingStatus('u1')).resolves.toEqual({
      complete: true,
      data: {
        intent: 'find',
        groupId: null,
        action: 'create',
        completedAt: 1700000000123,
      },
    });
    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
  });

  it('is incomplete for a missing doc or a failed read', async () => {
    await expect(UserModel.getOnboardingStatus('u1')).resolves.toEqual({
      complete: false,
      data: null,
    });
    failNext('get', new Error('offline'), 'users/u1');
    await expect(UserModel.getOnboardingStatus('u1')).resolves.toEqual({
      complete: false,
      data: null,
    });
  });

  it('marks onboarding complete, unset fields as null', async () => {
    seedDoc('users/u1', {});

    await UserModel.setOnboardingComplete('u1', {
      completedAt: 1700000000123,
    } as any);

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          onboardingComplete: true,
          onboardingData: {
            intent: null,
            groupId: null,
            action: null,
            completedAt: {__ts: 1700000000123},
          },
          updatedAt: SERVER_TS,
        },
      },
    ]);
  });

  it('rethrows a failed onboarding write', async () => {
    failNext('update', new Error('denied'), 'users/u1');
    await expect(
      UserModel.setOnboardingComplete('u1', {
        intent: 'find',
        completedAt: 1,
      } as any),
    ).rejects.toThrow('denied');
  });
});

describe('activity and login', () => {
  it.each([
    ['group_action', 'activityLog.lastGroupAction'],
    ['chat_message', 'activityLog.lastChatMessage'],
    ['meeting_attendance', 'activityLog.lastMeetingAttendance'],
  ])('%s also sets %s to the same Timestamp', async (type, field) => {
    seedDoc('users/u1', {});

    await UserModel.updateLastActivity('u1', type);

    const [entry] = getOpLog();
    expect(entry).toMatchObject({op: 'update', path: 'users/u1'});
    expect(entry.data).toEqual({
      lastActivityAt: TS,
      updatedAt: TS,
      [field]: TS,
    });
    expect(entry.data.updatedAt).toEqual(entry.data.lastActivityAt);
    expect(entry.data[field]).toEqual(entry.data.lastActivityAt);
  });

  it('an untyped activity sets only the two timestamps, and a failure is swallowed', async () => {
    seedDoc('users/u1', {});
    await UserModel.updateLastActivity('u1');
    expect(getOpLog()[0].data).toEqual({lastActivityAt: TS, updatedAt: TS});

    failNext('update', new Error('denied'), 'users/u1');
    await expect(
      UserModel.updateLastActivity('u1', 'chat_message'),
    ).resolves.toBeUndefined();
  });

  it('updateLastLogin sets three equal Timestamps and swallows a failure', async () => {
    seedDoc('users/u1', {});
    await UserModel.updateLastLogin('u1');

    const [entry] = getOpLog();
    expect(entry).toMatchObject({op: 'update', path: 'users/u1'});
    expect(entry.data).toEqual({
      lastLoginAt: TS,
      lastActivityAt: TS,
      updatedAt: TS,
    });
    expect(entry.data.lastActivityAt).toEqual(entry.data.lastLoginAt);

    failNext('update', new Error('denied'), 'users/u1');
    await expect(UserModel.updateLastLogin('u1')).resolves.toBeUndefined();
  });

  it('getActivityInfo reads the timestamps as Dates', async () => {
    seedDoc('users/u1', {
      lastActivityAt: Timestamp.fromMillis(3000),
      lastLoginAt: Timestamp.fromMillis(2000),
      activityLog: {lastChatMessage: Timestamp.fromMillis(1000)},
    });

    await expect(UserModel.getActivityInfo('u1')).resolves.toEqual({
      lastActivityAt: new Date(3000),
      lastLoginAt: new Date(2000),
      activityLog: {
        lastGroupAction: null,
        lastChatMessage: new Date(1000),
        lastMeetingAttendance: null,
      },
    });
    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
  });

  it('getActivityInfo is all null for a missing doc or a failed read', async () => {
    const empty = {
      lastActivityAt: null,
      lastLoginAt: null,
      activityLog: {
        lastGroupAction: null,
        lastChatMessage: null,
        lastMeetingAttendance: null,
      },
    };
    await expect(UserModel.getActivityInfo('u1')).resolves.toEqual(empty);
    failNext('get', new Error('offline'), 'users/u1');
    await expect(UserModel.getActivityInfo('u1')).resolves.toEqual(empty);
  });
});
