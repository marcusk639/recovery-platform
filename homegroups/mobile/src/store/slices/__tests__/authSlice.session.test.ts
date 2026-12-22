/**
 * Characterization: authSlice session thunks (checkAuthState, fetchUserData)
 * as they behave on main before the split.
 * "As-is" comments mark behavior pinned deliberately, not endorsed.
 */
import {
  makeStore,
  authState,
  entity,
  resetHarness,
  firebaseAuth,
  userModel,
  log,
  modelUser,
  firebaseUser,
  UID,
  checkAuthState,
  fetchUserData,
} from './authHarness';

beforeEach(resetHarness);

describe('checkAuthState', () => {
  it('stores the first auth user, fetches their data and unsubscribes', async () => {
    const unsubscribe = jest.fn();
    const user = firebaseUser();
    firebaseAuth.onAuthStateChanged.mockImplementation(cb => {
      // Firebase reports the initial state asynchronously.
      Promise.resolve().then(() => cb(user));
      return unsubscribe;
    });
    userModel.getById.mockResolvedValue(modelUser());
    const store = makeStore();

    const result = await store.dispatch(checkAuthState());

    expect(result.type).toBe('auth/checkAuthState/fulfilled');
    expect(result.payload).toBe(user);
    expect(authState(store).user).toBe(user);
    expect(authState(store).isAuthenticated).toBe(true);
    expect(userModel.getById).toHaveBeenCalledWith(UID);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('resolves null and fetches nothing when signed out', async () => {
    const unsubscribe = jest.fn();
    firebaseAuth.onAuthStateChanged.mockImplementation(cb => {
      Promise.resolve().then(() => cb(null));
      return unsubscribe;
    });
    const store = makeStore();

    const result = await store.dispatch(checkAuthState());

    expect(result.payload).toBeNull();
    expect(authState(store).isAuthenticated).toBe(false);
    expect(userModel.getById).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('cannot unsubscribe if the listener fires synchronously', async () => {
    const unsubscribe = jest.fn();
    firebaseAuth.onAuthStateChanged.mockImplementation(cb => {
      cb(null);
      return unsubscribe;
    });
    const store = makeStore();

    const result = await store.dispatch(checkAuthState());

    // As-is: `subscriber` is not yet assigned when a synchronous callback
    // runs, so the call throws after resolve() and the throw is swallowed by
    // the Promise executor. The listener is left subscribed.
    expect(result.type).toBe('auth/checkAuthState/fulfilled');
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('has no reducer of its own: status stays idle', async () => {
    firebaseAuth.onAuthStateChanged.mockImplementation(cb => {
      cb(null);
      return jest.fn();
    });
    const store = makeStore();
    await store.dispatch(checkAuthState());
    // As-is: no pending/fulfilled/rejected cases for checkAuthState.
    expect(authState(store).status).toBe('idle');
  });
});

describe('fetchUserData', () => {
  it('upserts the mapped user and records lastFetched', async () => {
    userModel.getById.mockResolvedValue(modelUser());
    const store = makeStore({error: 'old'});
    const before = Date.now();

    const result = await store.dispatch(fetchUserData(UID));

    expect(result.type).toBe('auth/fetchUserData/fulfilled');
    expect(authState(store).status).toBe('succeeded');
    expect(authState(store).error).toBeNull();
    expect(authState(store).lastFetched).toBeGreaterThanOrEqual(before);
    expect(entity(store)).toMatchObject({id: UID, displayName: 'Member'});
  });

  it('sets status loading while pending', () => {
    userModel.getById.mockReturnValue(new Promise(() => {}));
    const store = makeStore();
    store.dispatch(fetchUserData(UID));
    expect(authState(store).status).toBe('loading');
  });

  it('fulfils with null and warns when there is no user document', async () => {
    userModel.getById.mockResolvedValue(null);
    const store = makeStore();

    const result = await store.dispatch(fetchUserData(UID));

    expect(result.payload).toBeNull();
    expect(authState(store).status).toBe('succeeded');
    expect(authState(store).users.ids).toEqual([]);
    expect(authState(store).lastFetched).not.toBeNull();
    expect(log.warn).toHaveBeenCalledWith(
      'No user document found or mapping failed for user',
    );
  });

  it('rejects with the error message and marks the slice failed', async () => {
    const err = new Error('offline');
    userModel.getById.mockRejectedValue(err);
    const store = makeStore();

    const result = await store.dispatch(fetchUserData(UID));

    expect(result.type).toBe('auth/fetchUserData/rejected');
    expect(result.payload).toBe('offline');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('offline');
    expect(log.error).toHaveBeenCalledWith(
      'Fetch user data error (UserModel)',
      err,
    );
  });

  it('falls back to a fixed message when the error has none', async () => {
    userModel.getById.mockRejectedValue({});
    const store = makeStore();
    const result = await store.dispatch(fetchUserData(UID));
    expect(result.payload).toBe('Failed to fetch user data');
  });
});
