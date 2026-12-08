/**
 * authSlice's Firebase Auth calls, on the dual-shape auth mock
 * (__mocks__/firebase-modular/auth.js) whose namespaced and modular entry
 * points reach the instance methods spied on here. The models are mocked.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: checkAuthState's one-shot listener, sign-in, sign-up
 * (with and without onboarding), sign-out, and each rejection.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../../../models/UserModel', () => ({
  UserModel: {
    getById: jest.fn(() => Promise.resolve(null)),
    create: jest.fn(() => Promise.resolve({})),
    setOnboardingComplete: jest.fn(() => Promise.resolve()),
  },
}));
jest.mock('../../../models/MemberModel', () => ({MemberModel: {}}));
jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {
    addMember: jest.fn(() => Promise.resolve()),
    requestAdminAccess: jest.fn(() => Promise.resolve()),
  },
}));

import {configureStore} from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import authReducer, {
  checkAuthState,
  signIn,
  signOut,
  signUp,
  signUpAndCompleteOnboarding,
} from '../authSlice';
import {UserModel} from '../../../models/UserModel';
import {GroupModel} from '../../../models/GroupModel';

const {
  instance,
  setCurrentUser,
} = require('../../../../__mocks__/firebase-modular/auth');

const makeStore = () =>
  configureStore({
    reducer: {auth: authReducer},
    middleware: gDM => gDM({serializableCheck: false}),
  });

function newUser(uid = 'u1') {
  return {
    uid,
    email: 'pat@example.test',
    updateProfile: jest.fn(() => Promise.resolve()),
  };
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  setCurrentUser(null);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('checkAuthState', () => {
  it('resolves the current user once, sets it, loads its data and unsubscribes', async () => {
    const unsubscribe = jest.fn();
    const listen = jest
      .spyOn(instance, 'onAuthStateChanged')
      .mockImplementation((cb: any) => {
        Promise.resolve().then(() => cb({uid: 'u1'}));
        return unsubscribe;
      });
    const store = makeStore();

    const action = await store.dispatch(checkAuthState());

    expect(listen).toHaveBeenCalledTimes(1);
    expect(action.payload).toEqual({uid: 'u1'});
    expect(store.getState().auth.user).toEqual({uid: 'u1'});
    expect(UserModel.getById).toHaveBeenCalledWith('u1');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('resolves null when signed out, loading nothing', async () => {
    const store = makeStore();
    const action = await store.dispatch(checkAuthState());
    expect(action.payload).toBeNull();
    expect(store.getState().auth.isAuthenticated).toBe(false);
    expect(UserModel.getById).not.toHaveBeenCalled();
  });
});

describe('signIn', () => {
  it('signs in with email and password, then loads the user', async () => {
    const user = newUser();
    const call = jest
      .spyOn(instance, 'signInWithEmailAndPassword')
      .mockResolvedValue({user});

    const action = await makeStore().dispatch(
      signIn({email: 'a@b.test', password: 'pw'}),
    );

    expect(call.mock.calls).toEqual([['a@b.test', 'pw']]);
    expect(action.payload).toBe(user);
    expect(UserModel.getById).toHaveBeenCalledWith('u1');
  });

  it('rejects with the auth error message', async () => {
    jest
      .spyOn(instance, 'signInWithEmailAndPassword')
      .mockRejectedValue(new Error('wrong-password'));
    const action = await makeStore().dispatch(
      signIn({email: 'a', password: 'b'}),
    );
    expect(action.payload).toBe('wrong-password');
    expect(UserModel.getById).not.toHaveBeenCalled();
  });
});

describe('signUp', () => {
  it('creates the account, names it and writes the profile', async () => {
    const user = newUser();
    const call = jest
      .spyOn(instance, 'createUserWithEmailAndPassword')
      .mockResolvedValue({user});

    await makeStore().dispatch(
      signUp({email: 'a@b.test', password: 'pw', displayName: 'Pat'}),
    );

    expect(call.mock.calls).toEqual([['a@b.test', 'pw']]);
    expect(user.updateProfile.mock.calls).toEqual([[{displayName: 'Pat'}]]);
    expect((UserModel.create as jest.Mock).mock.calls).toEqual([
      [{uid: 'u1', email: 'a@b.test', displayName: 'Pat', homeGroups: []}],
    ]);
    expect(UserModel.getById).toHaveBeenCalledWith('u1');
  });

  it('rejects with the auth error and writes no profile', async () => {
    jest
      .spyOn(instance, 'createUserWithEmailAndPassword')
      .mockRejectedValue(new Error('email-already-in-use'));
    const action = await makeStore().dispatch(
      signUp({email: 'a', password: 'b', displayName: 'P'}),
    );
    expect(action.payload).toBe('email-already-in-use');
    expect(UserModel.create).not.toHaveBeenCalled();
  });
});

describe('signUpAndCompleteOnboarding', () => {
  it('creates the account in the group, asks for admin, completes onboarding', async () => {
    const user = newUser();
    const call = jest
      .spyOn(instance, 'createUserWithEmailAndPassword')
      .mockResolvedValue({user});

    const action = await makeStore().dispatch(
      signUpAndCompleteOnboarding({
        email: 'a@b.test',
        password: 'pw',
        displayName: 'Pat',
        intent: 'start' as any,
        groupId: 'g1',
        action: 'claim',
      }),
    );

    expect(call.mock.calls).toEqual([['a@b.test', 'pw']]);
    expect(user.updateProfile.mock.calls).toEqual([[{displayName: 'Pat'}]]);
    expect((UserModel.create as jest.Mock).mock.calls[0][0]).toEqual({
      uid: 'u1',
      email: 'a@b.test',
      displayName: 'Pat',
      homeGroups: ['g1'],
    });
    expect((GroupModel.addMember as jest.Mock).mock.calls).toEqual([
      ['g1', 'u1'],
    ]);
    expect((GroupModel.requestAdminAccess as jest.Mock).mock.calls).toEqual([
      ['g1', 'Requested during onboarding by Pat'],
    ]);
    expect(
      (UserModel.setOnboardingComplete as jest.Mock).mock.calls[0],
    ).toEqual([
      'u1',
      {
        intent: 'start',
        groupId: 'g1',
        action: 'claim',
        completedAt: expect.any(Number),
      },
    ]);
    expect((action.payload as any).user).toBe(user);
  });

  it('rejects when the account cannot be created, writing nothing', async () => {
    jest
      .spyOn(instance, 'createUserWithEmailAndPassword')
      .mockRejectedValue(new Error('weak-password'));
    const action = await makeStore().dispatch(
      signUpAndCompleteOnboarding({
        email: 'a',
        password: 'b',
        displayName: 'P',
        intent: 'start' as any,
      }),
    );
    expect(action.type).toBe('auth/signUpAndCompleteOnboarding/rejected');
    expect(UserModel.create).not.toHaveBeenCalled();
    expect(UserModel.setOnboardingComplete).not.toHaveBeenCalled();
  });
});

describe('signOut', () => {
  it('clears the onboarding cache, then signs out', async () => {
    const out = jest.spyOn(instance, 'signOut');

    const action = await makeStore().dispatch(signOut('u1'));

    expect(action.payload).toBeNull();
    expect(out.mock.calls).toEqual([[]]);
    expect((AsyncStorage.multiRemove as jest.Mock).mock.calls).toEqual([
      [
        [
          '@onboarding_complete',
          '@onboarding_intent',
          '@onboarding_group_id',
          '@onboarding_action',
        ],
      ],
      [['@onboarding_complete_u1', '@onboarding_data_u1']],
    ]);
    expect(
      (AsyncStorage.multiRemove as jest.Mock).mock.invocationCallOrder[1],
    ).toBeLessThan(out.mock.invocationCallOrder[0]);
  });

  it('rejects with the sign-out error', async () => {
    jest.spyOn(instance, 'signOut').mockRejectedValue(new Error('network'));
    const action = await makeStore().dispatch(signOut(undefined));
    expect(action.payload).toBe('network');
    expect(AsyncStorage.multiRemove).toHaveBeenCalledTimes(1);
  });
});
