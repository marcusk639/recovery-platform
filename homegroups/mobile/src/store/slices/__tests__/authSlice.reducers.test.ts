/**
 * Characterization: authSlice initial state, synchronous reducers, action
 * type strings and selectors as they are on main before the split.
 */
import {
  authReducer,
  makeStore,
  authState,
  resetHarness,
  firebaseUser,
  UID,
  clearError,
  setUser,
  setLocation,
  setPendingNavigation,
  clearPendingNavigation,
  login,
  logout,
  setLoading,
  setError,
  setOnboardingComplete,
  setOnboardingData,
  checkAuthState,
  fetchUserData,
  updateDisplayName,
  updateSobrietyDate,
  updateUserPrivacySettings,
  updateUserPhoto,
  signIn,
  signUp,
  signOut,
  checkOnboardingStatus,
  completeOnboarding,
  signUpAndCompleteOnboarding,
  updateUserPhoneNumber,
  updateFcmToken,
  updateSponsorSettings,
  selectUser,
  selectUserData,
  selectAuthStatus,
  selectAuthError,
  selectIsAuthenticated,
  selectUserLocation,
  selectPendingNavigation,
  selectOnboardingData,
} from './authHarness';

beforeEach(resetHarness);

const init = () => authReducer(undefined, {type: '@@INIT'});

describe('initial state', () => {
  it('has the documented shape', () => {
    expect(init()).toEqual({
      user: null,
      onboardingComplete: null,
      onboardingData: null,
      onboardingRoute: null,
      users: {ids: [], entities: {}},
      status: 'idle',
      error: null,
      isAuthenticated: false,
      lastFetched: null,
      location: null,
      pendingNavigation: null,
      loading: false,
    });
  });
});

describe('action types', () => {
  it('keeps every thunk prefix stable', () => {
    expect(
      [
        checkAuthState,
        fetchUserData,
        updateDisplayName,
        updateSobrietyDate,
        updateUserPrivacySettings,
        updateUserPhoto,
        signIn,
        signUp,
        signOut,
        checkOnboardingStatus,
        completeOnboarding,
        signUpAndCompleteOnboarding,
        updateUserPhoneNumber,
        updateFcmToken,
        updateSponsorSettings,
      ].map(t => t.typePrefix),
    ).toEqual([
      'auth/checkAuthState',
      'auth/fetchUserData',
      'auth/updateDisplayName',
      'auth/updateSobrietyDate',
      'auth/updateUserPrivacySettings',
      'auth/updateUserPhoto',
      'auth/signIn',
      'auth/signUp',
      'auth/signOut',
      'auth/checkOnboardingStatus',
      'auth/completeOnboarding',
      'auth/signUpAndCompleteOnboarding',
      'auth/updateUserPhoneNumber',
      'auth/updateFcmToken',
      'auth/updateSponsorSettings',
    ]);
  });

  it('keeps every action creator type stable', () => {
    expect(
      [
        clearError,
        setUser,
        setLocation,
        setPendingNavigation,
        clearPendingNavigation,
        login,
        logout,
        setLoading,
        setError,
        setOnboardingComplete,
        setOnboardingData,
      ].map(a => a.type),
    ).toEqual([
      'auth/clearError',
      'auth/setUser',
      'auth/setLocation',
      'auth/setPendingNavigation',
      'auth/clearPendingNavigation',
      'auth/login',
      'auth/logout',
      'auth/setLoading',
      'auth/setError',
      'auth/setOnboardingComplete',
      'auth/setOnboardingData',
    ]);
  });
});

describe('reducers', () => {
  it('setUser stores the user and derives isAuthenticated', () => {
    const user = firebaseUser();
    const a = authReducer(init(), setUser(user));
    expect(a.user).toBe(user);
    expect(a.isAuthenticated).toBe(true);
    const b = authReducer(a, setUser(null));
    expect(b.user).toBeNull();
    expect(b.isAuthenticated).toBe(false);
  });

  it('clearError and setError manage error', () => {
    const a = authReducer(init(), setError('boom'));
    expect(a.error).toBe('boom');
    expect(authReducer(a, clearError()).error).toBeNull();
  });

  it('login/logout flip isAuthenticated and clear error, leaving user alone', () => {
    const user = firebaseUser();
    const withUser = authReducer(
      authReducer(init(), setUser(user)),
      setError('e'),
    );
    const out = authReducer(withUser, logout());
    // As-is: logout does not clear state.user.
    expect(out).toMatchObject({isAuthenticated: false, error: null, user});
    const back = authReducer({...out, error: 'e'}, login());
    expect(back).toMatchObject({isAuthenticated: true, error: null});
  });

  it('setLoading writes the separate loading flag, not status', () => {
    const s = authReducer(init(), setLoading(true));
    expect(s.loading).toBe(true);
    expect(s.status).toBe('idle');
  });

  it('setLocation, onboarding setters and pending navigation', () => {
    const loc = {latitude: 1, longitude: 2} as any;
    const nav = {route: 'Group', params: {id: 'g'}};
    const data = {intent: 'join'} as any;
    let s = authReducer(init(), setLocation(loc));
    s = authReducer(s, setOnboardingComplete(true));
    s = authReducer(s, setOnboardingData(data));
    s = authReducer(s, setPendingNavigation(nav));
    expect(s).toMatchObject({
      location: loc,
      onboardingComplete: true,
      onboardingData: data,
      pendingNavigation: nav,
    });
    expect(
      authReducer(s, clearPendingNavigation()).pendingNavigation,
    ).toBeNull();
    expect(
      authReducer(s, setPendingNavigation(null)).pendingNavigation,
    ).toBeNull();
  });
});

describe('selectors', () => {
  function loaded() {
    const store = makeStore({
      status: 'failed',
      error: 'err',
      location: {latitude: 1} as any,
      pendingNavigation: {route: 'R', params: {}},
      onboardingData: {intent: 'join'} as any,
    });
    store.dispatch(setUser(firebaseUser()));
    store.dispatch({
      type: 'auth/fetchUserData/fulfilled',
      payload: {id: UID, uid: UID, displayName: 'Me'},
    });
    store.dispatch({
      type: 'auth/fetchUserData/fulfilled',
      payload: {id: 'other', uid: 'other', displayName: 'Other'},
    });
    store.dispatch(setError('err'));
    return store;
  }

  it('read straight from state.auth', () => {
    const state = loaded().getState() as any;
    expect(selectUser(state)).toBe(state.auth.user);
    expect(selectAuthStatus(state)).toBe('succeeded');
    expect(selectAuthError(state)).toBe('err');
    expect(selectIsAuthenticated(state)).toBe(true);
    expect(selectUserLocation(state)).toEqual({latitude: 1});
    expect(selectPendingNavigation(state)).toEqual({route: 'R', params: {}});
    expect(selectOnboardingData(state)).toEqual({intent: 'join'});
  });

  it('selectUserData picks the signed-in user entity and memoizes', () => {
    const state = loaded().getState() as any;
    const first = selectUserData(state);
    expect(first).toMatchObject({id: UID, displayName: 'Me'});
    expect(selectUserData(state)).toBe(first);
  });

  it('selectUserData is null when signed out or the entity is missing', () => {
    const store = makeStore();
    expect(selectUserData(store.getState() as any)).toBeNull();
    store.dispatch(setUser(firebaseUser('nobody')));
    expect(selectUserData(store.getState() as any)).toBeNull();
    expect(authState(store).isAuthenticated).toBe(true);
  });
});
