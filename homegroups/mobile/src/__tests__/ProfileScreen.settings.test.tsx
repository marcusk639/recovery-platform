import {Alert} from 'react-native';
import {
  act,
  alertCalls,
  failWith,
  flipSwitch,
  flush,
  fullUserData,
  mockDispatch,
  render,
  resetState,
  setUp,
  switchFor,
  updateSponsorSettings,
  updateUserNotificationSettings,
  updateUserPrivacySettings,
} from './profileScreenHarness';

// Characterization tests: pin the privacy, notification and sponsorship
// switches before the screen is split.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const BLUE = '#2196F3';
const WHITE = '#FFFFFF';
const renderWith = (userData: Record<string, unknown> | null) => {
  resetState({userData: userData && {id: 'user1', ...userData}});
  return render();
};
const looks = (root: Root, label: string) => {
  const sw = switchFor(root, label);
  return sw && [sw.props.value, sw.props.thumbColor];
};

const PRIVACY = {
  showSobrietyDate: 'Show Sobriety Time/Date',
  showPhoneNumber: 'Show Phone Number',
  allowDirectMessages: 'Allow Direct Messages',
} as const;
const NOTIFY = {
  meetings: 'Meeting Reminders',
  announcements: 'Group Announcements',
  celebrations: 'Celebrations',
  dailyReflections: 'Daily Reflection',
} as const;

describe('ProfileScreen — privacy settings', () => {
  it('reflects the stored settings', async () => {
    const root = await renderWith(fullUserData());
    expect(looks(root, PRIVACY.showSobrietyDate)).toEqual([true, BLUE]);
    expect(looks(root, PRIVACY.showPhoneNumber)).toEqual([false, WHITE]);
    expect(looks(root, PRIVACY.allowDirectMessages)).toEqual([false, WHITE]);
    expect(switchFor(root, PRIVACY.showPhoneNumber).props.trackColor).toEqual({
      false: '#E0E0E0',
      true: '#90CAF9',
    });
  });

  it('defaults to hidden date and phone, direct messages allowed', async () => {
    const root = await renderWith({});
    expect(looks(root, PRIVACY.showSobrietyDate)).toEqual([false, WHITE]);
    expect(looks(root, PRIVACY.showPhoneNumber)).toEqual([false, WHITE]);
    expect(looks(root, PRIVACY.allowDirectMessages)).toEqual([true, BLUE]);
  });

  // The switch's own value is ignored: the stored value is negated.
  it.each([
    ['showSobrietyDate', {showSobrietyDate: false}],
    ['showPhoneNumber', {showPhoneNumber: true}],
    ['allowDirectMessages', {allowDirectMessages: true}],
  ] as const)('toggles %s and sends all three', async (key, change) => {
    const root = await renderWith(fullUserData());
    await flipSwitch(root, PRIVACY[key], true);
    const payload = {
      showSobrietyDate: true,
      showPhoneNumber: false,
      allowDirectMessages: false,
      ...change,
    };
    expect(updateUserPrivacySettings).toHaveBeenCalledWith(payload);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/updateUserPrivacySettings',
      payload,
    });
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('fills the defaults into the payload', async () => {
    const root = await renderWith({});
    await flipSwitch(root, PRIVACY.showPhoneNumber, false);
    expect(updateUserPrivacySettings).toHaveBeenCalledWith({
      showSobrietyDate: false,
      showPhoneNumber: true,
      allowDirectMessages: true,
    });
  });

  it('does nothing without user data', async () => {
    const root = await renderWith(null);
    await flipSwitch(root, PRIVACY.showSobrietyDate, true);
    expect(updateUserPrivacySettings).not.toHaveBeenCalled();
    // Only the mount-time fetch for the missing data is dispatched.
    expect(mockDispatch.mock.calls.map(([a]) => a.type)).toEqual([
      'auth/fetchUserData',
    ]);
  });

  it.each([
    [new Error('Denied'), 'Denied'],
    [
      'User not logged in',
      'Failed to update privacy settings. Please try again.',
    ],
  ])('alerts a failure (%s)', async (reason, shown) => {
    mockDispatch.mockReturnValue(failWith(reason));
    const root = await renderWith(fullUserData());
    await flipSwitch(root, PRIVACY.allowDirectMessages, true);
    expect(alertCalls()).toEqual([['Error', shown]]);
  });
});

describe('ProfileScreen — notification settings', () => {
  it('reflects the stored settings', async () => {
    const root = await renderWith(fullUserData());
    expect(looks(root, NOTIFY.meetings)).toEqual([false, WHITE]);
    expect(looks(root, NOTIFY.announcements)).toEqual([true, BLUE]);
    expect(looks(root, NOTIFY.celebrations)).toEqual([false, WHITE]);
    expect(looks(root, NOTIFY.dailyReflections)).toEqual([false, WHITE]);
  });

  it('defaults every switch on, with a white thumb on all but Daily Reflection', async () => {
    const root = await renderWith({});
    expect(looks(root, NOTIFY.meetings)).toEqual([true, WHITE]);
    expect(looks(root, NOTIFY.announcements)).toEqual([true, WHITE]);
    expect(looks(root, NOTIFY.celebrations)).toEqual([true, WHITE]);
    expect(looks(root, NOTIFY.dailyReflections)).toEqual([true, BLUE]);
  });

  it.each(Object.keys(NOTIFY) as (keyof typeof NOTIFY)[])(
    'sends the new %s value with the other three stored values',
    async key => {
      const root = await renderWith(fullUserData());
      await flipSwitch(root, NOTIFY[key], true);
      const payload = {
        meetings: false,
        announcements: true,
        celebrations: false,
        dailyReflections: false,
        [key]: true,
      };
      expect(updateUserNotificationSettings).toHaveBeenCalledWith(payload);
      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'auth/updateNotificationSettings',
        payload,
      });
      expect(Alert.alert).not.toHaveBeenCalled();
    },
  );

  it('fills missing values with true, even without user data', async () => {
    const root = await renderWith(null);
    await flipSwitch(root, NOTIFY.celebrations, false);
    expect(updateUserNotificationSettings).toHaveBeenCalledWith({
      meetings: true,
      announcements: true,
      celebrations: false,
      dailyReflections: true,
    });
  });

  it('swaps only the changed switch for a spinner while saving', async () => {
    let finish!: () => void;
    const saving = new Promise<void>(r => (finish = r));
    mockDispatch.mockReturnValue({unwrap: () => saving});
    const root = await renderWith(fullUserData());
    await flipSwitch(root, NOTIFY.announcements, false);
    expect(switchFor(root, NOTIFY.announcements)).toBeNull();
    const spinners = root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinners).toHaveLength(1);
    expect(spinners[0].props.color).toBe(BLUE);
    expect(switchFor(root, NOTIFY.meetings)).not.toBeNull();
    await act(async () => {
      finish();
      await flush();
    });
    expect(switchFor(root, NOTIFY.announcements)).not.toBeNull();
  });

  it.each([
    [new Error('Offline'), 'Offline'],
    ['User not logged in', 'Failed to update notification settings'],
  ])('alerts a failure (%s) and restores the switch', async (reason, shown) => {
    mockDispatch.mockReturnValue(failWith(reason));
    const root = await renderWith(fullUserData());
    await flipSwitch(root, NOTIFY.meetings, true);
    expect(alertCalls()).toEqual([['Error', shown]]);
    expect(switchFor(root, NOTIFY.meetings)).not.toBeNull();
  });
});

describe('ProfileScreen — sponsorship availability', () => {
  const LABEL = 'Available to sponsor';

  it('reflects availability, defaulting to unavailable', async () => {
    let root = await renderWith(fullUserData());
    expect(looks(root, LABEL)).toEqual([true, BLUE]);
    root = await renderWith({});
    expect(looks(root, LABEL)).toEqual([false, WHITE]);
  });

  it('sends the new value with the stored requirements and bio', async () => {
    const root = await renderWith(fullUserData());
    await flipSwitch(root, LABEL, false);
    const payload = {isAvailable: false, requirements: ['A'], bio: 'bio'};
    expect(updateSponsorSettings).toHaveBeenCalledWith(payload);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/updateSponsorSettings',
      payload,
    });
  });

  it('fills default requirements and an empty bio', async () => {
    const root = await renderWith({});
    await flipSwitch(root, LABEL, true);
    expect(updateSponsorSettings).toHaveBeenCalledWith({
      isAvailable: true,
      requirements: ['30 days sober', 'Work the steps'],
      bio: '',
    });
  });

  it('does not wait for or report the result', async () => {
    const unwrap = jest.fn(() => Promise.reject(new Error('x')));
    mockDispatch.mockReturnValue({unwrap});
    const root = await renderWith(fullUserData());
    await flipSwitch(root, LABEL, false);
    expect(unwrap).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});
