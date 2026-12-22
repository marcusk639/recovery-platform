/**
 * services/firebase/auth's Google and Apple sign-in: Firebase Auth calls and
 * the syncUserClaims callable (operation log), with UserModel mocked. Same
 * mocks as auth.email.test.ts.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. The auth mock is the dual-shape one plus
 * signInWithCredential and the Google/Apple providers, all reaching one
 * instance whose methods are spied on. Pins the credential arguments, new vs
 * returning user, and every refusal.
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
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {appleAuth} from '@invertase/react-native-apple-authentication';
import {getOpLog, resetOpLog} from '../../../../__mocks__/firebase-modular/log';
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

describe('Google', () => {
  it('refuses without an ID token, signing nobody in', async () => {
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({data: {}});
    const signIn = jest.spyOn(instance, 'signInWithCredential');
    await expect(authService.signInWithGoogle()).rejects.toThrow(
      'Google Sign-In failed - no ID token returned',
    );
    expect(signIn).not.toHaveBeenCalled();
  });

  it('signs in with the Google credential and creates a new user', async () => {
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
      data: {idToken: 'g-token'},
    });
    const cred = userCredential(true);
    const signIn = jest
      .spyOn(instance, 'signInWithCredential')
      .mockResolvedValue(cred);

    await expect(authService.signInWithGoogle()).resolves.toBe(cred);

    expect(signIn.mock.calls).toEqual([
      [{providerId: 'google.com', idToken: 'g-token'}],
    ]);
    expect(userModel.create.mock.calls).toEqual([
      [
        {
          email: 'pat@example.test',
          displayName: 'Pat',
          photoUrl: 'https://img.test/p.png',
        },
      ],
    ]);
    expect(userModel.update).not.toHaveBeenCalled();
  });

  it('a returning Google user gets lastLogin and a claims sync', async () => {
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
      data: {idToken: 'g-token'},
    });
    jest
      .spyOn(instance, 'signInWithCredential')
      .mockResolvedValue(userCredential(false));
    signedIn();

    await authService.signInWithGoogle();
    await flush();

    expect(userModel.update).toHaveBeenCalledWith('u1', {
      lastLogin: expect.any(Date),
    });
    expect(userModel.create).not.toHaveBeenCalled();
    expect(getOpLog().map(e => e.path)).toEqual(['syncUserClaims']);
  });
});

describe('Apple', () => {
  beforeAll(() => {
    // The jest.setup.js apple mock has no Operation/Scope; the service reads both.
    Object.assign(appleAuth, {
      Operation: {LOGIN: 1},
      Scope: {EMAIL: 0, FULL_NAME: 1},
    });
  });

  it('refuses off iOS and without an identity token', async () => {
    const signIn = jest.spyOn(instance, 'signInWithCredential');
    setOS('android');
    await expect(authService.signInWithApple()).rejects.toThrow(
      'Apple Sign In is only supported on iOS devices',
    );
    setOS('ios');
    (appleAuth.performRequest as jest.Mock).mockResolvedValueOnce({
      identityToken: null,
    });
    await expect(authService.signInWithApple()).rejects.toThrow(
      'Apple Sign-In failed - no identity token returned',
    );
    expect(signIn).not.toHaveBeenCalled();
  });

  it('a new user with a name: userCredential(token, nonce), profile name, then create', async () => {
    (appleAuth.performRequest as jest.Mock).mockResolvedValueOnce({
      identityToken: 'a-token',
      nonce: 'a-nonce',
      fullName: {givenName: 'Sam'},
    });
    const cred = userCredential(true);
    const signIn = jest
      .spyOn(instance, 'signInWithCredential')
      .mockResolvedValue(cred);

    await authService.signInWithApple();

    expect(signIn.mock.calls).toEqual([
      [{providerId: 'apple.com', idToken: 'a-token', nonce: 'a-nonce'}],
    ]);
    expect((appleAuth.performRequest as jest.Mock).mock.calls).toEqual([
      [{requestedOperation: 1, requestedScopes: [0, 1]}],
    ]);
    expect(cred.user.updateProfile.mock.calls).toEqual([
      [{displayName: 'Sam'}],
    ]);
    expect(userModel.create.mock.calls).toEqual([
      [{email: 'pat@example.test', displayName: 'Sam'}],
    ]);
  });

  it('a new user without a name gets no profile; a returning one gets lastLogin', async () => {
    (appleAuth.performRequest as jest.Mock).mockResolvedValueOnce({
      identityToken: 't',
      nonce: 'n',
    });
    const cred = userCredential(true);
    jest
      .spyOn(instance, 'signInWithCredential')
      .mockResolvedValueOnce(cred)
      .mockResolvedValueOnce(userCredential(false));
    await authService.signInWithApple();
    expect(cred.user.updateProfile).not.toHaveBeenCalled();
    expect(userModel.create).not.toHaveBeenCalled();
    expect(userModel.update).not.toHaveBeenCalled();

    (appleAuth.performRequest as jest.Mock).mockResolvedValueOnce({
      identityToken: 't',
      nonce: 'n',
    });
    signedIn();
    await authService.signInWithApple();
    await flush();
    expect(userModel.update).toHaveBeenCalledWith('u1', {
      lastLogin: expect.any(Date),
    });
    expect(getOpLog().map(e => e.path)).toEqual(['syncUserClaims']);
  });
});
