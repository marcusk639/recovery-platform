/**
 * Characterization: the compound signUpAndCompleteOnboarding thunk as it
 * behaves on main before the split.
 */
import {
  makeStore,
  authState,
  resetHarness,
  firebaseAuth,
  userModel,
  groupModel,
  storage,
  log,
  firebaseUser,
  modelUser,
  UID,
  signUpAndCompleteOnboarding,
} from './authHarness';

let now: jest.SpyInstance;
beforeEach(async () => {
  await resetHarness();
  now = jest.spyOn(Date, 'now').mockReturnValue(1234);
  userModel.getById.mockResolvedValue(modelUser());
});
afterEach(() => now.mockRestore());

const base = {
  email: 'n@example.test',
  password: 'pw',
  displayName: 'New',
  intent: 'join' as any,
};

function accountCreated() {
  const user = firebaseUser();
  firebaseAuth.createUserWithEmailAndPassword.mockResolvedValue({user});
  return user;
}

describe('signUpAndCompleteOnboarding', () => {
  it('creates the account, joins and claims the group, completes onboarding', async () => {
    const user = accountCreated();
    const store = makeStore();
    const pending = store.dispatch(
      signUpAndCompleteOnboarding({...base, groupId: 'g1', action: 'claim'}),
    );
    expect(authState(store).status).toBe('loading');
    const result = await pending;

    const data = {
      intent: 'join',
      groupId: 'g1',
      action: 'claim',
      completedAt: 1234,
    };
    expect(result.type).toBe('auth/signUpAndCompleteOnboarding/fulfilled');
    expect(result.payload).toEqual({user, onboardingData: data});
    expect(user.updateProfile).toHaveBeenCalledWith({displayName: 'New'});
    expect(userModel.create).toHaveBeenCalledWith({
      uid: UID,
      email: 'n@example.test',
      displayName: 'New',
      homeGroups: ['g1'],
    });
    expect(groupModel.addMember).toHaveBeenCalledWith('g1', UID);
    // As-is: the display name is embedded in the admin request message.
    expect(groupModel.requestAdminAccess).toHaveBeenCalledWith(
      'g1',
      'Requested during onboarding by New',
    );
    expect(userModel.setOnboardingComplete).toHaveBeenCalledWith(UID, data);
    expect(await storage.getItem(`@onboarding_complete_${UID}`)).toBe('true');
    expect(await storage.getItem(`@onboarding_data_${UID}`)).toBe(
      JSON.stringify(data),
    );
    expect(await storage.getItem('@onboarding_complete')).toBe('true');
    expect(await storage.getItem('@onboarding_intent')).toBe('join');
    expect(await storage.getItem('@onboarding_group_id')).toBe('g1');
    expect(await storage.getItem('@onboarding_action')).toBe('claim');
    expect(userModel.getById).toHaveBeenCalledWith(UID);
    const s = authState(store);
    expect(s.onboardingComplete).toBe(true);
    expect(s.onboardingData).toEqual(data);
    expect(s.isAuthenticated).toBe(true);
    expect(s.status).toBe('succeeded');
    expect(s.error).toBeNull();
  });

  it('joins without an admin request when action is create', async () => {
    accountCreated();
    const store = makeStore();
    await store.dispatch(
      signUpAndCompleteOnboarding({...base, groupId: 'g1', action: 'create'}),
    );
    expect(groupModel.addMember).toHaveBeenCalledWith('g1', UID);
    expect(groupModel.requestAdminAccess).not.toHaveBeenCalled();
  });

  it('skips the group entirely and normalizes groupId to null', async () => {
    accountCreated();
    const store = makeStore();
    const result = await store.dispatch(signUpAndCompleteOnboarding(base));
    expect(userModel.create).toHaveBeenCalledWith(
      expect.objectContaining({homeGroups: []}),
    );
    expect(groupModel.addMember).not.toHaveBeenCalled();
    expect((result.payload as any).onboardingData).toEqual({
      intent: 'join',
      groupId: null,
      action: undefined,
      completedAt: 1234,
    });
    expect(await storage.getItem('@onboarding_group_id')).toBeNull();
    expect(await storage.getItem('@onboarding_action')).toBeNull();
  });

  it('swallows a group join failure and still completes', async () => {
    accountCreated();
    groupModel.addMember.mockRejectedValueOnce(new Error('full'));
    const store = makeStore();

    const result = await store.dispatch(
      signUpAndCompleteOnboarding({...base, groupId: 'g1', action: 'claim'}),
    );

    expect(result.type).toBe('auth/signUpAndCompleteOnboarding/fulfilled');
    expect(groupModel.requestAdminAccess).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(
      'Failed to join group during onboarding',
      'full',
    );
    // As-is: the user doc still lists the group the join failed for.
    expect(userModel.create).toHaveBeenCalledWith(
      expect.objectContaining({homeGroups: ['g1']}),
    );
    expect(authState(store).onboardingComplete).toBe(true);
  });

  it.each([
    ['auth/email-already-in-use', 'This email is already registered'],
    ['auth/weak-password', 'Password is too weak'],
    ['auth/invalid-email', 'Invalid email address'],
  ])('maps %s to a friendly message', async (code, message) => {
    const err = Object.assign(new Error('raw'), {code});
    firebaseAuth.createUserWithEmailAndPassword.mockRejectedValue(err);
    const store = makeStore();

    const result = await store.dispatch(signUpAndCompleteOnboarding(base));

    expect(result.payload).toBe(message);
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe(message);
    expect(log.error).toHaveBeenCalledWith(
      'Error in signUpAndCompleteOnboarding',
      err,
    );
  });

  it('passes other errors through by message, else a fallback', async () => {
    accountCreated();
    userModel.setOnboardingComplete.mockRejectedValueOnce(new Error('denied'));
    const store = makeStore();
    const a = await store.dispatch(signUpAndCompleteOnboarding(base));
    // As-is: the account and user doc already exist; nothing is rolled back.
    expect(a.payload).toBe('denied');
    expect(authState(store).onboardingComplete).toBeNull();

    firebaseAuth.createUserWithEmailAndPassword.mockRejectedValue({});
    const b = await store.dispatch(signUpAndCompleteOnboarding(base));
    expect(b.payload).toBe('Failed to complete sign up');
  });
});
