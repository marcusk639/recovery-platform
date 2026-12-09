import {Alert, StyleSheet} from 'react-native';
import {
  act,
  alertCalls,
  byTestID,
  flush,
  fullUserData,
  mockCallable,
  mockDispatch,
  mockDocGet,
  mockFlags,
  mockHttpsCallable,
  mockNavigate,
  pressableFor,
  press,
  render,
  resetState,
  setUp,
  signOut,
  texts,
} from './profileScreenHarness';

// Characterization tests: pin the daily check-in, sign-out and navigation
// before the screen is split.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const streak = (root: Root) =>
  texts(byTestID(root, 'profile-streak-card')[0]).filter((_, i) =>
    [0, 2].includes(i),
  );
const checkInWith = async (data: Record<string, unknown>) => {
  mockCallable.mockResolvedValue({data});
  const root = await render();
  await press(root, 'profile-check-in-button');
  return root;
};

describe('ProfileScreen — daily check-in', () => {
  it('calls recordCheckIn with an empty payload', async () => {
    await checkInWith({currentStreak: 1, longestStreak: 1, isNewDay: true});
    expect(mockHttpsCallable).toHaveBeenCalledWith('recordCheckIn');
    expect(mockCallable).toHaveBeenCalledWith({});
  });

  it('celebrates a multi-day streak and updates both counts', async () => {
    const root = await checkInWith({
      currentStreak: 5,
      longestStreak: 12,
      lastCheckInDate: '2026-12-08',
      isNewDay: true,
    });
    expect(alertCalls()).toEqual([['Day 5!', "You're on a 5-day streak!"]]);
    expect(streak(root)).toEqual(['5', '12']);
  });

  it('encourages a first day', async () => {
    await checkInWith({currentStreak: 1, longestStreak: 3, isNewDay: true});
    expect(alertCalls()).toEqual([['Day 1!', 'Great start! Keep showing up.']]);
  });

  it('says so when already checked in today', async () => {
    const root = await checkInWith({
      currentStreak: 2,
      longestStreak: 2,
      isNewDay: false,
    });
    expect(alertCalls()).toEqual([
      [
        'Already checked in',
        "You've already checked in today. See you tomorrow!",
      ],
    ]);
    expect(streak(root)).toEqual(['2', '2']);
  });

  it('keeps the button live after a stored check-in for today', async () => {
    mockDocGet.mockResolvedValue({
      data: () => ({
        checkInStreak: {
          currentStreak: 3,
          longestStreak: 3,
          lastCheckInDate: new Date().toISOString().slice(0, 10),
        },
      }),
    });
    const root = await render();
    const button = byTestID(root, 'profile-check-in-button')[0];
    expect(button.props.accessibilityState).toEqual({disabled: false});
    expect(texts(button)).toEqual(['Check In Today']);
  });

  it('dims, disables and relabels the button while checking in', async () => {
    let finish!: (v: unknown) => void;
    mockCallable.mockReturnValue(new Promise(r => (finish = r)));
    const root = await render();
    await press(root, 'profile-check-in-button');
    const button = byTestID(root, 'profile-check-in-button')[0];
    expect(texts(button)).toEqual(['Checking in...']);
    expect(button.props.accessibilityState).toEqual({disabled: true});
    // TouchableOpacity animates its host view's opacity from the style it is
    // given, so read the style the screen passes in.
    const touchable = root.findAll(
      n =>
        typeof n.type !== 'string' &&
        n.props.testID === 'profile-check-in-button' &&
        n.props.onPress,
    )[0];
    expect(StyleSheet.flatten(touchable.props.style).opacity).toBe(0.6);
    await act(async () => {
      finish({data: {currentStreak: 1, longestStreak: 1, isNewDay: true}});
      await flush();
    });
    expect(texts(byTestID(root, 'profile-check-in-button')[0])).toEqual([
      'Check In Today',
    ]);
  });

  it.each([
    [new Error('Too many requests'), 'Too many requests'],
    [{code: 'internal'}, 'Failed to record check-in.'],
  ])(
    'alerts a failure (%s) and keeps the old counts',
    async (reason, shown) => {
      mockCallable.mockRejectedValue(reason);
      const root = await render();
      await press(root, 'profile-check-in-button');
      expect(alertCalls()).toEqual([['Error', shown]]);
      expect(streak(root)).toEqual(['0', '0']);
      expect(texts(byTestID(root, 'profile-check-in-button')[0])).toEqual([
        'Check In Today',
      ]);
    },
  );
});

describe('ProfileScreen — sign out', () => {
  const buttons = () => alertCalls()[0][2];

  it('asks for confirmation before signing out', async () => {
    const root = await render();
    await press(root, 'profile-sign-out-button');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Sign Out',
      'Are you sure you want to sign out?',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Sign Out', onPress: expect.any(Function), style: 'destructive'},
      ],
    );
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs out with the Redux uid once confirmed', async () => {
    const root = await render();
    await press(root, 'profile-sign-out-button');
    await act(async () => buttons()[1].onPress());
    expect(signOut).toHaveBeenCalledWith('user1');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/signOut',
      payload: 'user1',
    });
  });

  it('signs out with an undefined uid when there is no Redux user', async () => {
    resetState({user: null, userData: null});
    const root = await render();
    await press(root, 'profile-sign-out-button');
    await act(async () => buttons()[1].onPress());
    expect(signOut).toHaveBeenCalledWith(undefined);
  });
});

describe('ProfileScreen — navigation', () => {
  it.each([
    ['profile-recovery-journey-button', 'MyRecoveryJourney'],
    ['profile-sobriety-tracker-button', 'SobrietyTracker'],
    ['profile-daily-reflection-button', 'DailyReflection'],
    ['profile-literature-button', 'LiteratureIndex'],
    ['profile-sobriety-calculator-button', 'SobrietyCalculator'],
    ['profile-my-sponsorships-button', 'MySponsorships'],
    ['profile-check-in-streak-button', 'CheckInStreak'],
    ['profile-step-tracker-button', 'StepTracker'],
  ])('%s opens %s with no params', async (testID, route) => {
    resetState({userData: fullUserData()});
    Object.keys(mockFlags).forEach(k => (mockFlags[k] = true));
    const root = await render();
    await press(root, testID);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(route);
  });

  it('opens the gratitude journal from both of its buttons', async () => {
    const root = await render();
    const both = byTestID(root, 'profile-gratitude-journal-button');
    expect(both).toHaveLength(2);
    for (const button of both) {
      await act(async () => button.props.onClick());
    }
    expect(mockNavigate.mock.calls).toEqual([
      ['GratitudeJournal'],
      ['GratitudeJournal'],
    ]);
  });

  it('leaves the privacy and terms links inert', async () => {
    const root = await render();
    for (const label of ['Privacy Policy', 'Terms of Service']) {
      const link = pressableFor(root, label);
      await act(async () => link.props.onClick());
    }
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});
