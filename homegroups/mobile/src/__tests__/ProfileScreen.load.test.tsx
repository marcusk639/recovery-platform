import {Alert} from 'react-native';
import {
  byTestID,
  fetchUserData,
  has,
  mockAuth,
  mockCollection,
  mockDispatch,
  mockDoc,
  mockDocGet,
  render,
  resetState,
  setUp,
  texts,
  toggleEdit,
} from './profileScreenHarness';

// Characterization tests: pin what ProfileScreen loads on mount, before the
// screen is split into hooks and components.
setUp();

const streakNumbers = (root: Awaited<ReturnType<typeof render>>) => {
  const card = byTestID(root, 'profile-streak-card')[0];
  return texts(card);
};

describe('ProfileScreen — fetching the user document', () => {
  it('fetches user data for the Redux uid when none is loaded', async () => {
    resetState({userData: null});
    await render();
    expect(fetchUserData).toHaveBeenCalledWith('user1');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/fetchUserData',
      payload: 'user1',
    });
  });

  it('refetches while the auth status is idle, even with data loaded', async () => {
    resetState({authStatus: 'idle'});
    await render();
    expect(fetchUserData).toHaveBeenCalledTimes(1);
  });

  it('does not refetch once data is loaded and the status has moved on', async () => {
    await render();
    expect(fetchUserData).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('does not fetch without a signed-in Redux user', async () => {
    resetState({user: null, userData: null, authStatus: 'idle'});
    await render();
    expect(fetchUserData).not.toHaveBeenCalled();
  });

  it('renders the full screen with fallbacks while loading and without a user', async () => {
    resetState({user: null, userData: null, authStatus: 'loading'});
    const root = await render();
    expect(has(root, 'profile-screen')).toBe(true);
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
    const all = texts(root);
    expect(all).toEqual(
      expect.arrayContaining(['User', 'No email', 'Add Photo', 'U']),
    );
    // Display name, phone and sobriety date all read "Not set".
    expect(all.filter(t => t === 'Not set')).toHaveLength(3);
    expect(all).not.toContain('Sober Time:');
    expect(has(root, 'profile-sobriety-tracker-button')).toBe(false);
    expect(has(root, 'profile-sign-out-button')).toBe(true);
  });
});

describe('ProfileScreen — auth error', () => {
  it('alerts the Redux auth error on mount', async () => {
    resetState({authError: 'Session expired'});
    await render();
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Session expired');
  });

  it('stays quiet without an auth error', async () => {
    await render();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});

describe('ProfileScreen — check-in streak read', () => {
  it('reads users/{auth uid} directly from Firestore, not the Redux uid', async () => {
    mockAuth.currentUser = {uid: 'auth-uid'};
    await render();
    expect(mockCollection).toHaveBeenCalledTimes(1);
    expect(mockCollection).toHaveBeenCalledWith('users');
    expect(mockDoc).toHaveBeenCalledWith('auth-uid');
    expect(mockDocGet).toHaveBeenCalledTimes(1);
  });

  it('shows the stored current and longest streak', async () => {
    mockDocGet.mockResolvedValue({
      data: () => ({
        checkInStreak: {
          currentStreak: 4,
          longestStreak: 9,
          lastCheckInDate: '2026-01-01',
        },
      }),
    });
    const root = await render();
    expect(streakNumbers(root)).toEqual([
      '4',
      'Day Streak',
      '9',
      'Longest',
      'Check In Today',
    ]);
  });

  it('shows zeros when the document has no streak', async () => {
    const root = await render();
    expect(streakNumbers(root)).toEqual([
      '0',
      'Day Streak',
      '0',
      'Longest',
      'Check In Today',
    ]);
  });

  it('shows zeros when the document does not exist', async () => {
    mockDocGet.mockResolvedValue({data: () => undefined});
    const root = await render();
    expect(streakNumbers(root).slice(0, 3)).toEqual(['0', 'Day Streak', '0']);
  });

  it('swallows a failed read silently', async () => {
    mockDocGet.mockRejectedValue(new Error('offline'));
    const root = await render();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(streakNumbers(root)[0]).toBe('0');
  });

  it('skips the read without a Firebase auth user', async () => {
    mockAuth.currentUser = null;
    await render();
    expect(mockCollection).not.toHaveBeenCalled();
    expect(mockDocGet).not.toHaveBeenCalled();
  });

  it('reads once per mount, not on every render', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await toggleEdit(root, 'Display Name');
    expect(mockDocGet).toHaveBeenCalledTimes(1);
  });
});
