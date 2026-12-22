/**
 * UserModel's signed-in-user paths against the normalized Firebase operation
 * log: getCurrentUser, getCurrentAuthUser, isSuperAdmin, create,
 * syncUserProfileFromAuth and updatePhotoURL, with every signed-out or
 * wrong-user refusal.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. The auth mock is the dual-shape one plus the namespaced
 * `firebase` export UserModel reads `firebase.auth()` from; every entry point
 * reaches the same instance. update and addFcmToken stay in
 * UserModel.oplog.test.ts.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () => {
  const authMock = require('../../../__mocks__/firebase-modular/auth');
  return {...authMock, firebase: {auth: authMock.default}};
});

import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {UserModel} from '../UserModel';

const {setCurrentUser} = require('../../../__mocks__/firebase-modular/auth');

const TS = {__ts: expect.any(Number)};

function signIn(overrides: Record<string, unknown> = {}) {
  const user = {
    uid: 'u1',
    email: 'pat@example.test',
    displayName: 'Pat',
    photoURL: null,
    phoneNumber: null,
    updateProfile: jest.fn(() => Promise.resolve()),
    getIdTokenResult: jest.fn(() => Promise.resolve({claims: {}})),
    ...overrides,
  };
  setCurrentUser(user);
  return user;
}

beforeEach(() => {
  resetOpLog();
  setCurrentUser(null);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('getCurrentUser', () => {
  it('is null with no read when signed out', async () => {
    await expect(UserModel.getCurrentUser()).resolves.toBeNull();
    expect(getOpLog()).toEqual([]);
  });

  it('reads users/{uid} and returns it with the uid', async () => {
    signIn();
    seedDoc('users/u1', {displayName: 'Pat', role: 'user'});

    await expect(UserModel.getCurrentUser()).resolves.toEqual({
      uid: 'u1',
      displayName: 'Pat',
      role: 'user',
    });
    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
  });

  it('is null when the user doc does not exist', async () => {
    signIn();
    await expect(UserModel.getCurrentUser()).resolves.toBeNull();
    expect(getOpLog().map(e => [e.op, e.path])).toEqual([['get', 'users/u1']]);
  });
});

describe('getCurrentAuthUser and isSuperAdmin', () => {
  it('returns the auth current user', () => {
    expect(UserModel.getCurrentAuthUser()).toBeNull();
    const user = signIn();
    expect(UserModel.getCurrentAuthUser()).toBe(user);
  });

  it('is false when signed out', async () => {
    await expect(UserModel.isSuperAdmin()).resolves.toBe(false);
  });

  it('reads the claim from a force-refreshed token', async () => {
    const user = signIn({
      getIdTokenResult: jest.fn(() =>
        Promise.resolve({claims: {superAdmin: true}}),
      ),
    });
    await expect(UserModel.isSuperAdmin()).resolves.toBe(true);
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true);
  });

  it('is false without the claim or when the token read fails', async () => {
    signIn();
    await expect(UserModel.isSuperAdmin()).resolves.toBe(false);
    signIn({getIdTokenResult: jest.fn(() => Promise.reject(new Error('x')))});
    await expect(UserModel.isSuperAdmin()).resolves.toBe(false);
  });
});

describe('create', () => {
  it('refuses when signed out, writing nothing', async () => {
    await expect(UserModel.create({displayName: 'Pat'})).rejects.toThrow(
      'No authenticated user',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('sets users/{uid} with the defaults, the given fields and Timestamps', async () => {
    signIn();

    const created = await UserModel.create({
      displayName: 'Pat K',
      recoveryDate: '2020-01-02T00:00:00.000Z',
      homeGroups: ['g1'],
      phoneNumber: undefined,
    });

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path, e.options])).toEqual([
      ['set', 'users/u1', undefined],
    ]);
    expect(log[0].data).toEqual({
      uid: 'u1',
      email: 'pat@example.test',
      displayName: 'Pat K',
      photoUrl: null,
      phoneNumber: null,
      fcmTokens: [],
      homeGroups: ['g1'],
      role: 'user',
      favoriteMeetings: [],
      sobrietyStartDate: {__ts: Date.parse('2020-01-02T00:00:00.000Z')},
      createdAt: TS,
      updatedAt: TS,
      lastLogin: TS,
      notificationSettings: {
        meetings: true,
        announcements: true,
        celebrations: true,
        groupChatMentions: true,
        allowPushNotifications: true,
      },
      privacySettings: {
        showRecoveryDate: false,
        allowDirectMessages: true,
        showPhoneNumber: false,
      },
    });
    expect(created.uid).toBe('u1');
    expect(created.displayName).toBe('Pat K');
  });

  it('writes onboarding data with completedAt as a Timestamp', async () => {
    signIn();
    await UserModel.create({
      onboardingComplete: true,
      onboardingData: {
        intent: 'find',
        groupId: null,
        action: undefined,
        completedAt: 1700000000123,
      },
    } as any);

    expect(getOpLog()[0].data).toMatchObject({
      onboardingComplete: true,
      onboardingData: {
        intent: 'find',
        groupId: null,
        action: undefined,
        completedAt: {__ts: 1700000000123},
      },
    });
  });
});

describe('syncUserProfileFromAuth', () => {
  it('refuses (null, no reads) when signed out or for another uid', async () => {
    await expect(UserModel.syncUserProfileFromAuth('u1')).resolves.toBeNull();
    signIn();
    await expect(UserModel.syncUserProfileFromAuth('u2')).resolves.toBeNull();
    expect(getOpLog()).toEqual([]);
  });

  it('is null after one read when the user doc is missing', async () => {
    signIn();
    await expect(UserModel.syncUserProfileFromAuth('u1')).resolves.toBeNull();
    expect(getOpLog().map(e => [e.op, e.path])).toEqual([['get', 'users/u1']]);
  });

  it('copies the auth profile onto users/{uid} and reads it back', async () => {
    signIn({photoURL: 'https://img.test/p.png'});
    seedDoc('users/u1', {email: 'old@example.test'});

    const user = await UserModel.syncUserProfileFromAuth('u1');

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'users/u1'],
      ['update', 'users/u1'],
      ['get', 'users/u1'],
    ]);
    expect(log[1].data).toEqual({
      displayName: 'Pat',
      email: 'pat@example.test',
      photoUrl: 'https://img.test/p.png',
      updatedAt: TS,
    });
    expect(user?.photoUrl).toBe('https://img.test/p.png');
  });
});

describe('updatePhotoURL', () => {
  it('refuses when signed out or for another uid, writing nothing', async () => {
    await expect(UserModel.updatePhotoURL('u1', 'https://x')).rejects.toThrow(
      'User not authenticated or ID mismatch',
    );
    const user = signIn();
    await expect(UserModel.updatePhotoURL('u2', 'https://x')).rejects.toThrow(
      'User not authenticated or ID mismatch',
    );
    expect(user.updateProfile).not.toHaveBeenCalled();
    expect(getOpLog()).toEqual([]);
  });

  it('updates the auth profile, then users/{uid}, then reads it back', async () => {
    const user = signIn();
    seedDoc('users/u1', {email: 'pat@example.test'});

    await UserModel.updatePhotoURL('u1', 'https://img.test/new.png');

    expect(user.updateProfile.mock.calls).toEqual([
      [{photoURL: 'https://img.test/new.png'}],
    ]);
    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'users/u1'],
      ['update', 'users/u1'],
      ['get', 'users/u1'],
    ]);
    expect(log[1].data).toEqual({
      photoUrl: 'https://img.test/new.png',
      updatedAt: TS,
    });
  });

  it('throws after the profile update when the user doc is missing', async () => {
    const user = signIn();
    await expect(UserModel.updatePhotoURL('u1', 'https://x')).rejects.toThrow(
      'User document not found',
    );
    expect(user.updateProfile).toHaveBeenCalledTimes(1);
    expect(getOpLog().map(e => e.op)).toEqual(['get']);
  });
});
