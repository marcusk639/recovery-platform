/**
 * UserModel (and GroupModel's user lookup) against the normalized Firebase
 * operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 1). This file
 * stays byte-identical until the modular Firebase migration is done (Task 7).
 * The "User not found" refusal is the path that breaks mobile login for
 * accounts with no users/{uid} doc (readiness plan, F-AU-03); it is pinned
 * here as it is, not fixed.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {UserModel} from '../UserModel';
import {GroupModel} from '../GroupModel';

const SERVER_TS = {__fv: 'serverTimestamp'};

beforeEach(() => {
  resetOpLog();
});

describe('UserModel.update', () => {
  it('updates the given fields, merges settings and reads the user back', async () => {
    seedDoc('users/u1', {
      email: 'pat@example.test',
      privacySettings: {showRecoveryDate: false, showPhoneNumber: true},
    });

    await UserModel.update('u1', {
      displayName: 'Pat',
      privacySettings: {showRecoveryDate: true},
    } as any);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'users/u1'],
      ['update', 'users/u1'],
      ['get', 'users/u1'],
    ]);
    expect(log[1].data).toEqual({
      displayName: 'Pat',
      updatedAt: {__ts: expect.any(Number)},
      privacySettings: {showRecoveryDate: true, showPhoneNumber: true},
    });
  });

  it('refuses when the user doc does not exist, writing nothing', async () => {
    await expect(
      UserModel.update('u1', {displayName: 'Pat'} as any),
    ).rejects.toThrow('User not found');
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});

describe('UserModel.addFcmToken', () => {
  it('adds the token with arrayUnion', async () => {
    seedDoc('users/u1', {fcmTokens: []});

    await UserModel.addFcmToken('u1', 'tok-1');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          fcmTokens: {__fv: 'arrayUnion', items: ['tok-1']},
          updatedAt: SERVER_TS,
        },
      },
    ]);
  });

  it('swallows a failed write instead of throwing', async () => {
    seedDoc('users/u1', {});
    failNext('update', new Error('offline'), 'users/u1');

    await expect(UserModel.addFcmToken('u1', 'tok-1')).resolves.toBeUndefined();
  });
});

describe('GroupModel.addMember', () => {
  it('refuses when the user does not exist and writes nothing', async () => {
    await expect(GroupModel.addMember('g1', 'u1')).rejects.toThrow(
      'User not found',
    );
    expect(getOpLog().every(e => e.op === 'get')).toBe(true);
  });
});
