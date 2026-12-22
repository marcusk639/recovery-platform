/**
 * services/firebase/auth's email flows, tokens and claims: Firebase Auth calls
 * and the syncUserClaims callable (operation log), with UserModel mocked.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. The auth mock is the dual-shape one plus
 * signInWithCredential and the Google/Apple providers, all reaching one
 * instance whose methods are spied on. Pins register, sign-in, sign-out and
 * reset, the token refresh and claims reads, and the permission-denied retry
 * ladder.
 */
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/auth', () => {
  const m = require('../../../../__mocks__/firebase-modular/auth');
  m.instance.signInWithCredential = async () => ({});
  const GoogleAuthProvider = {
    credential: (idToken: string) => ({providerId: 'google.com', idToken}),
  };
  const AppleAuthProvider = {
    credential: (idToken: string, nonce: string) => ({
      providerId: 'apple.com',
      idToken,
      nonce,
    }),
  };
  const auth = Object.assign(() => m.instance, {
    GoogleAuthProvider,
    AppleAuthProvider,
  });
  return {
    ...m,
    default: auth,
    GoogleAuthProvider,
    AppleAuthProvider,
    signInWithCredential: (a: any, credential: unknown) =>
      a.signInWithCredential(credential),
  };
});
jest.mock('../config', () => ({
  auth: require('@react-native-firebase/auth').default(),
  firestore: {},
}));
jest.mock('../../../models/UserModel', () => ({
  __esModule: true,
  default: {create: jest.fn(), update: jest.fn(), getById: jest.fn()},
}));

import {Platform} from 'react-native';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import UserModel from '../../../models/UserModel';
import * as authService from '../auth';

const {
  instance,
  setCurrentUser,
} = require('../../../../__mocks__/firebase-modular/auth');
const userModel = UserModel as jest.Mocked<typeof UserModel>;

const setOS = (os: string) =>
  Object.defineProperty(Platform, 'OS', {value: os, configurable: true});
const flush = () => new Promise(resolve => setImmediate(resolve));

function signedIn() {
  const user = {
    uid: 'u1',
    getIdToken: jest.fn(() => Promise.resolve('fresh-token')),
    getIdTokenResult: jest.fn(() =>
      Promise.resolve({claims: {groupAdmin: ['g1']}}),
    ),
  };
  setCurrentUser(user);
  return user;
}

function userCredential(
  isNewUser: boolean,
  user: Record<string, unknown> = {},
) {
  return {
    additionalUserInfo: {isNewUser},
    user: {
      uid: 'u1',
      email: 'pat@example.test',
      displayName: 'Pat',
      photoURL: 'https://img.test/p.png',
      updateProfile: jest.fn(() => Promise.resolve()),
      ...user,
    },
  };
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  resetOpLog();
  setCurrentUser(null);
  setOS('ios');
  ['log', 'warn', 'error'].forEach(k =>
    jest.spyOn(console, k as any).mockImplementation(() => {}),
  );
});

describe('email', () => {
  it('registers, sets the display name, then creates the profile', async () => {
    const cred = userCredential(true);
    const create = jest
      .spyOn(instance, 'createUserWithEmailAndPassword')
      .mockResolvedValue(cred);

    await expect(
      authService.registerWithEmail({
        email: 'a@b.test',
        password: 'pw',
        displayName: 'Pat',
        recoveryDate: '2020-01-01',
      }),
    ).resolves.toBe(cred);

    expect(create.mock.calls).toEqual([['a@b.test', 'pw']]);
    expect(cred.user.updateProfile.mock.calls).toEqual([
      [{displayName: 'Pat'}],
    ]);
    expect(userModel.create.mock.calls).toEqual([
      [{email: 'a@b.test', displayName: 'Pat', recoveryDate: '2020-01-01'}],
    ]);
  });

  it('signs in, stamps lastLogin and syncs claims in the background', async () => {
    const cred = userCredential(false);
    const user = signedIn();
    const signIn = jest
      .spyOn(instance, 'signInWithEmailAndPassword')
      .mockResolvedValue(cred);

    await authService.loginWithEmail({email: 'a@b.test', password: 'pw'});
    await flush();

    expect(signIn.mock.calls).toEqual([['a@b.test', 'pw']]);
    expect(userModel.update).toHaveBeenCalledWith('u1', {
      lastLogin: expect.any(Date),
    });
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'syncUserClaims', data: {}},
    ]);
    expect(user.getIdToken).toHaveBeenCalledWith(true);
  });

  it('rethrows sign-in, sign-out and reset failures', async () => {
    jest
      .spyOn(instance, 'signInWithEmailAndPassword')
      .mockRejectedValue(new Error('wrong-password'));
    jest.spyOn(instance, 'signOut').mockRejectedValue(new Error('x'));
    jest
      .spyOn(instance, 'sendPasswordResetEmail')
      .mockRejectedValue(new Error('user-not-found'));

    await expect(
      authService.loginWithEmail({email: 'a', password: 'b'}),
    ).rejects.toThrow('wrong-password');
    await expect(authService.logoutUser()).rejects.toThrow('x');
    await expect(authService.resetPassword('a@b.test')).rejects.toThrow(
      'user-not-found',
    );
    expect(userModel.update).not.toHaveBeenCalled();
  });

  it('signs out and sends the reset email to the given address', async () => {
    const out = jest.spyOn(instance, 'signOut').mockResolvedValue(undefined);
    const reset = jest
      .spyOn(instance, 'sendPasswordResetEmail')
      .mockResolvedValue(undefined);

    await authService.logoutUser();
    await authService.resetPassword('a@b.test');

    expect(out.mock.calls).toEqual([[]]);
    expect(reset.mock.calls).toEqual([['a@b.test']]);
  });
});

describe('tokens and claims', () => {
  it('refreshAuthToken is null when signed out, else a forced refresh', async () => {
    await expect(authService.refreshAuthToken()).resolves.toBeNull();
    const user = signedIn();
    await expect(authService.refreshAuthToken()).resolves.toBe('fresh-token');
    expect(user.getIdToken.mock.calls).toEqual([[true]]);
  });

  it('syncUserClaims calls the callable with {}, refreshes, and returns its data', async () => {
    seedCall('syncUserClaims', {success: true, message: 'ok'});
    signedIn();
    await expect(authService.syncUserClaims()).resolves.toEqual({
      success: true,
      message: 'ok',
    });
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'syncUserClaims', data: {}},
    ]);

    failNext('call', new Error('internal'), 'syncUserClaims');
    await expect(authService.syncUserClaims()).rejects.toThrow('internal');
  });

  it('getUserClaims is null when signed out or on failure, else the claims', async () => {
    await expect(authService.getUserClaims()).resolves.toBeNull();
    const user = signedIn();
    await expect(authService.getUserClaims()).resolves.toEqual({
      groupAdmin: ['g1'],
    });
    expect(user.getIdTokenResult.mock.calls).toEqual([[]]);
    user.getIdTokenResult.mockRejectedValueOnce(new Error('x'));
    await expect(authService.getUserClaims()).resolves.toBeNull();
  });

  it('withAutoTokenRefresh retries after a refresh, then after a claims sync', async () => {
    const user = signedIn();
    const denied = Object.assign(new Error('denied'), {
      code: 'firestore/permission-denied',
    });
    const op = jest
      .fn()
      .mockRejectedValueOnce(denied)
      .mockRejectedValueOnce(denied)
      .mockResolvedValue('ok');

    await expect(authService.withAutoTokenRefresh(op)).resolves.toBe('ok');

    expect(op).toHaveBeenCalledTimes(3);
    expect(user.getIdToken).toHaveBeenCalledTimes(2);
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'syncUserClaims', data: {}},
    ]);
  });
});
