/**
 * Characterization: authSlice credential thunks (signIn, signUp, signOut) as
 * they behave on main before the split.
 * "As-is" comments mark behavior pinned deliberately, not endorsed.
 */
import {
  makeStore,
  signedInStore,
  authState,
  resetHarness,
  firebaseAuth,
  userModel,
  storage,
  modelUser,
  firebaseUser,
  UID,
  signIn,
  signUp,
  signOut,
} from './authHarness';

beforeEach(resetHarness);

describe('signIn', () => {
  it('signs in, kicks off fetchUserData and marks authenticated', async () => {
    const user = firebaseUser();
    firebaseAuth.signInWithEmailAndPassword.mockResolvedValue({user});
    userModel.getById.mockResolvedValue(modelUser());
    const store = makeStore();

    const result = await store.dispatch(
      signIn({email: 'a@example.test', password: 'pw'}),
    );

    expect(firebaseAuth.signInWithEmailAndPassword).toHaveBeenCalledWith(
      'a@example.test',
      'pw',
    );
    expect(result.type).toBe('auth/signIn/fulfilled');
    expect(result.payload).toBe(user);
    expect(userModel.getById).toHaveBeenCalledWith(UID);
    expect(authState(store).isAuthenticated).toBe(true);
    expect(authState(store).error).toBeNull();
    // As-is: signIn does not set state.user; that is left to the
    // onAuthStateChanged path (checkAuthState/setUser).
    expect(authState(store).user).toBeNull();
  });

  it('sets status loading while pending', () => {
    firebaseAuth.signInWithEmailAndPassword.mockReturnValue(
      new Promise(() => {}),
    );
    const store = makeStore();
    store.dispatch(signIn({email: 'a', password: 'b'}));
    expect(authState(store).status).toBe('loading');
  });

  it('rejects with the Firebase message', async () => {
    firebaseAuth.signInWithEmailAndPassword.mockRejectedValue(
      new Error('wrong password'),
    );
    const store = makeStore();
    const result = await store.dispatch(signIn({email: 'a', password: 'b'}));
    expect(result.payload).toBe('wrong password');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('wrong password');
    expect(authState(store).isAuthenticated).toBe(false);
  });

  it('falls back to "Failed to sign in"', async () => {
    firebaseAuth.signInWithEmailAndPassword.mockRejectedValue({});
    const store = makeStore();
    const result = await store.dispatch(signIn({email: 'a', password: 'b'}));
    expect(result.payload).toBe('Failed to sign in');
    expect(authState(store).error).toBe('Failed to sign in');
  });
});

describe('signUp', () => {
  const input = {email: 'n@example.test', password: 'pw', displayName: 'New'};

  it('creates the account, profile and user doc, then fetches', async () => {
    const user = firebaseUser();
    firebaseAuth.createUserWithEmailAndPassword.mockResolvedValue({user});
    userModel.create.mockResolvedValue(modelUser());
    userModel.getById.mockResolvedValue(modelUser());
    const store = makeStore();

    const result = await store.dispatch(signUp(input));

    expect(result.type).toBe('auth/signUp/fulfilled');
    expect(user.updateProfile).toHaveBeenCalledWith({displayName: 'New'});
    expect(userModel.create).toHaveBeenCalledWith({
      uid: UID,
      email: 'n@example.test',
      displayName: 'New',
      homeGroups: [],
    });
    expect(userModel.getById).toHaveBeenCalledWith(UID);
    expect(authState(store).isAuthenticated).toBe(true);
    expect(authState(store).status).toBe('succeeded');
  });

  it('sets status loading while pending', () => {
    firebaseAuth.createUserWithEmailAndPassword.mockReturnValue(
      new Promise(() => {}),
    );
    const store = makeStore();
    store.dispatch(signUp(input));
    expect(authState(store).status).toBe('loading');
  });

  it('rejects when the user doc write fails, after the account exists', async () => {
    firebaseAuth.createUserWithEmailAndPassword.mockResolvedValue({
      user: firebaseUser(),
    });
    userModel.create.mockRejectedValue(new Error('denied'));
    const store = makeStore();

    const result = await store.dispatch(signUp(input));

    // As-is: no rollback of the Firebase Auth account already created.
    expect(result.payload).toBe('denied');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('denied');
  });

  it('falls back to "Failed to sign up"', async () => {
    firebaseAuth.createUserWithEmailAndPassword.mockRejectedValue({});
    const store = makeStore();
    const result = await store.dispatch(signUp(input));
    expect(result.payload).toBe('Failed to sign up');
    expect(authState(store).error).toBe('Failed to sign up');
  });
});

describe('signOut', () => {
  it('clears legacy and per-user onboarding keys, then signs out', async () => {
    firebaseAuth.signOut.mockResolvedValue(undefined);
    const {store} = signedInStore({withEntity: true});
    store.dispatch({type: 'auth/setOnboardingComplete', payload: true});

    const result = await store.dispatch(signOut(UID));

    expect(storage.multiRemove).toHaveBeenNthCalledWith(1, [
      '@onboarding_complete',
      '@onboarding_intent',
      '@onboarding_group_id',
      '@onboarding_action',
    ]);
    expect(storage.multiRemove).toHaveBeenNthCalledWith(2, [
      `@onboarding_complete_${UID}`,
      `@onboarding_data_${UID}`,
    ]);
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(result.payload).toBeNull();
    const s = authState(store);
    expect(s.status).toBe('succeeded');
    expect(s.user).toBeNull();
    expect(s.isAuthenticated).toBe(false);
    expect(s.onboardingComplete).toBeNull();
    expect(s.onboardingData).toBeNull();
    // As-is: the signed-out user's entity stays in state.auth.users.
    expect(s.users.ids).toEqual([UID]);
  });

  it('skips the per-user keys when no userId is given', async () => {
    firebaseAuth.signOut.mockResolvedValue(undefined);
    const store = makeStore();
    await store.dispatch(signOut());
    expect(storage.multiRemove).toHaveBeenCalledTimes(1);
  });

  it('sets status loading while pending', () => {
    firebaseAuth.signOut.mockReturnValue(new Promise(() => {}));
    const store = makeStore();
    store.dispatch(signOut());
    expect(authState(store).status).toBe('loading');
  });

  it('never reaches Firebase signOut when clearing storage fails', async () => {
    storage.multiRemove.mockRejectedValueOnce(new Error('disk'));
    const {store} = signedInStore();

    const result = await store.dispatch(signOut(UID));

    // As-is: the user stays signed in to Firebase.
    expect(firebaseAuth.signOut).not.toHaveBeenCalled();
    expect(result.payload).toBe('disk');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('disk');
    expect(authState(store).isAuthenticated).toBe(true);
  });

  it('falls back to "Failed to sign out"', async () => {
    firebaseAuth.signOut.mockRejectedValue({});
    const store = makeStore();
    const result = await store.dispatch(signOut());
    expect(result.payload).toBe('Failed to sign out');
    expect(authState(store).error).toBe('Failed to sign out');
  });
});
