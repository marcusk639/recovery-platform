/**
 * Characterization: authSlice onboarding-status thunks (checkOnboardingStatus,
 * completeOnboarding) as they behave on main before the split.
 */
import {
  makeStore,
  authState,
  resetHarness,
  userModel,
  storage,
  log,
  UID,
  checkOnboardingStatus,
  completeOnboarding,
} from './authHarness';

beforeEach(resetHarness);

const DATA = {intent: 'join', groupId: 'g1', completedAt: 1} as any;

describe('checkOnboardingStatus', () => {
  it('trusts Firestore when complete and caches the result', async () => {
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: true,
      data: DATA,
    });
    const store = makeStore();

    const result = await store.dispatch(checkOnboardingStatus(UID));

    expect(result.payload).toEqual({complete: true, data: DATA});
    expect(await storage.getItem(`@onboarding_complete_${UID}`)).toBe('true');
    expect(await storage.getItem(`@onboarding_data_${UID}`)).toBe(
      JSON.stringify(DATA),
    );
    const s = authState(store);
    expect(s.onboardingComplete).toBe(true);
    expect(s.onboardingData).toEqual(DATA);
    expect(s.status).toBe('succeeded');
    expect(s.error).toBeNull();
  });

  it('caches only the flag when Firestore is complete without data', async () => {
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: true,
      data: null,
    });
    const store = makeStore();
    await store.dispatch(checkOnboardingStatus(UID));
    expect(await storage.getItem(`@onboarding_complete_${UID}`)).toBe('true');
    expect(await storage.getItem(`@onboarding_data_${UID}`)).toBeNull();
  });

  it('falls back to a cached completion when Firestore says incomplete', async () => {
    await storage.setItem(`@onboarding_complete_${UID}`, 'true');
    await storage.setItem(`@onboarding_data_${UID}`, JSON.stringify(DATA));
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: false,
      data: null,
    });
    const store = makeStore();

    const result = await store.dispatch(checkOnboardingStatus(UID));

    // As-is: a stale cache overrides Firestore's "not complete".
    expect(result.payload).toEqual({complete: true, data: DATA});
    expect(authState(store).onboardingComplete).toBe(true);
  });

  it('returns cached completion with null data when only the flag is cached', async () => {
    await storage.setItem(`@onboarding_complete_${UID}`, 'true');
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: false,
      data: null,
    });
    const store = makeStore();
    const result = await store.dispatch(checkOnboardingStatus(UID));
    expect(result.payload).toEqual({complete: true, data: null});
  });

  it('reports incomplete when neither source has completion', async () => {
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: false,
      data: null,
    });
    const store = makeStore();
    const pending = store.dispatch(checkOnboardingStatus(UID));
    expect(authState(store).status).toBe('loading');
    const result = await pending;
    expect(result.payload).toEqual({complete: false, data: null});
    expect(authState(store).onboardingComplete).toBe(false);
    expect(authState(store).onboardingData).toBeNull();
  });

  it('on a Firestore error, logs and fulfils from the cache', async () => {
    await storage.setItem(`@onboarding_complete_${UID}`, 'true');
    await storage.setItem(`@onboarding_data_${UID}`, JSON.stringify(DATA));
    const err = new Error('offline');
    userModel.getOnboardingStatus.mockRejectedValue(err);
    const store = makeStore();

    const result = await store.dispatch(checkOnboardingStatus(UID));

    expect(result.type).toBe('auth/checkOnboardingStatus/fulfilled');
    expect(result.payload).toEqual({complete: true, data: DATA});
    expect(log.error).toHaveBeenCalledWith(
      'Error checking onboarding status',
      err,
    );
  });

  it('on a Firestore error with no cache, rejects and defaults to onboarding', async () => {
    userModel.getOnboardingStatus.mockRejectedValue(new Error('offline'));
    const store = makeStore({onboardingComplete: true});

    const result = await store.dispatch(checkOnboardingStatus(UID));

    expect(result.payload).toBe('offline');
    const s = authState(store);
    expect(s.onboardingComplete).toBe(false);
    expect(s.status).toBe('failed');
    expect(s.error).toBe('offline');
  });

  it('logs a cache read failure and rejects with the original message', async () => {
    userModel.getOnboardingStatus.mockRejectedValue({});
    const cacheErr = new Error('disk');
    storage.getItem.mockRejectedValueOnce(cacheErr);
    const store = makeStore();

    const result = await store.dispatch(checkOnboardingStatus(UID));

    expect(result.payload).toBe('Failed to check onboarding status');
    expect(log.error).toHaveBeenCalledWith('Error reading cache', cacheErr);
  });

  it('a corrupt cached payload ends in rejection', async () => {
    await storage.setItem(`@onboarding_complete_${UID}`, 'true');
    await storage.setItem(`@onboarding_data_${UID}`, '{not json');
    userModel.getOnboardingStatus.mockResolvedValue({
      complete: false,
      data: null,
    });
    const store = makeStore();

    const result = await store.dispatch(checkOnboardingStatus(UID));

    // As-is: JSON.parse throws in the main path and again in the fallback,
    // so the user is sent back to onboarding despite the cached flag.
    expect(result.type).toBe('auth/checkOnboardingStatus/rejected');
    expect(authState(store).onboardingComplete).toBe(false);
  });
});

describe('completeOnboarding', () => {
  let now: jest.SpyInstance;
  beforeEach(() => {
    now = jest.spyOn(Date, 'now').mockReturnValue(1234);
  });
  afterEach(() => now.mockRestore());

  it('saves to Firestore, per-user cache and legacy keys', async () => {
    const store = makeStore();
    const pending = store.dispatch(
      completeOnboarding({
        userId: UID,
        intent: 'join' as any,
        groupId: 'g1',
        action: 'claim',
      }),
    );
    expect(authState(store).status).toBe('loading');
    const result = await pending;

    const expected = {
      intent: 'join',
      groupId: 'g1',
      action: 'claim',
      completedAt: 1234,
    };
    expect(result.payload).toEqual(expected);
    expect(userModel.setOnboardingComplete).toHaveBeenCalledWith(UID, expected);
    expect(await storage.getItem(`@onboarding_complete_${UID}`)).toBe('true');
    expect(await storage.getItem(`@onboarding_data_${UID}`)).toBe(
      JSON.stringify(expected),
    );
    expect(await storage.getItem('@onboarding_complete')).toBe('true');
    expect(await storage.getItem('@onboarding_intent')).toBe('join');
    expect(await storage.getItem('@onboarding_group_id')).toBe('g1');
    expect(await storage.getItem('@onboarding_action')).toBe('claim');
    const s = authState(store);
    expect(s.onboardingComplete).toBe(true);
    expect(s.onboardingData).toEqual(expected);
    expect(s.status).toBe('succeeded');
  });

  it('skips the group and action legacy keys when absent', async () => {
    const store = makeStore();
    await store.dispatch(
      completeOnboarding({
        userId: UID,
        intent: 'explore' as any,
        groupId: null,
      }),
    );
    expect(await storage.getItem('@onboarding_group_id')).toBeNull();
    expect(await storage.getItem('@onboarding_action')).toBeNull();
  });

  it('logs and rejects when Firestore fails, writing no cache', async () => {
    const err = new Error('denied');
    userModel.setOnboardingComplete.mockRejectedValueOnce(err);
    const store = makeStore();

    const result = await store.dispatch(
      completeOnboarding({userId: UID, intent: 'join' as any, groupId: null}),
    );

    expect(result.payload).toBe('denied');
    expect(log.error).toHaveBeenCalledWith('Error completing onboarding', err);
    expect(await storage.getItem(`@onboarding_complete_${UID}`)).toBeNull();
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('denied');
    expect(authState(store).onboardingComplete).toBeNull();
  });

  it('falls back to "Failed to complete onboarding"', async () => {
    userModel.setOnboardingComplete.mockRejectedValueOnce({});
    const store = makeStore();
    const result = await store.dispatch(
      completeOnboarding({userId: UID, intent: 'join' as any, groupId: null}),
    );
    expect(result.payload).toBe('Failed to complete onboarding');
  });
});
