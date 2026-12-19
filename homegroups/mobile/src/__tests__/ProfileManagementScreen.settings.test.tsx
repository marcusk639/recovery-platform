import {
  alertCalls,
  failWith,
  flipSwitch,
  fullUserData,
  isDisabled,
  layoutHash,
  mockDispatch,
  press,
  render,
  resetState,
  setUp,
  switchFor,
  toggleEdit,
  updateUserNotificationSettings,
  updateUserPrivacySettings,
} from './profileManagementHarness';

setUp();

const SAVE_PRIVACY = 'Save Privacy Settings';
const SAVE_NOTIFICATIONS = 'Save Notification Settings';

describe('ProfileManagementScreen — privacy settings', () => {
  beforeEach(() => resetState({userData: fullUserData()}));

  it('saves nothing until Save is pressed', async () => {
    const root = await render();
    await flipSwitch(root, 'Allow direct messages', true);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(switchFor(root, 'Allow direct messages').props.thumbColor).toBe(
      '#2196F3',
    );
    expect(isDisabled(root, SAVE_PRIVACY)).toBe(false);
  });

  it('saves all three switches from the form', async () => {
    const root = await render();
    await flipSwitch(root, 'Share recovery date with groups', false);
    await flipSwitch(root, 'Share phone number with groups', true);
    await flipSwitch(root, 'Allow direct messages', true);
    await press(root, SAVE_PRIVACY);
    expect(updateUserPrivacySettings).toHaveBeenCalledWith({
      showSobrietyDate: false,
      showPhoneNumber: true,
      allowDirectMessages: true,
    });
    expect(alertCalls()).toEqual([]);
  });

  it('saves the stored values when nothing changed', async () => {
    const root = await render();
    await press(root, SAVE_PRIVACY);
    expect(updateUserPrivacySettings).toHaveBeenCalledWith({
      showSobrietyDate: true,
      showPhoneNumber: false,
      allowDirectMessages: false,
    });
  });

  it('alerts the rejection message or the fallback', async () => {
    mockDispatch.mockReturnValueOnce(failWith(new Error('Offline')));
    mockDispatch.mockReturnValueOnce(failWith('plain'));
    const root = await render();
    await press(root, SAVE_PRIVACY);
    await press(root, SAVE_PRIVACY);
    expect(alertCalls()).toEqual([
      ['Error', 'Offline'],
      ['Error', 'Failed to update privacy settings. Please try again.'],
    ]);
  });
});

describe('ProfileManagementScreen — notification settings', () => {
  it('saves all four switches when one changed', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    await flipSwitch(root, 'Meeting Reminders', true);
    await flipSwitch(root, 'Daily Reflections', true);
    await press(root, SAVE_NOTIFICATIONS);
    expect(updateUserNotificationSettings).toHaveBeenCalledWith({
      meetings: true,
      announcements: true,
      celebrations: false,
      dailyReflections: true,
    });
    expect(alertCalls()).toEqual([]);
  });

  it('reports no changes when the switches match the store', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    await press(root, SAVE_NOTIFICATIONS);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([
      ['Info', 'No changes were made to notification settings.'],
    ]);
  });

  it('reports no changes after flipping a switch back', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    await flipSwitch(root, 'Celebrations', true);
    await flipSwitch(root, 'Celebrations', false);
    await press(root, SAVE_NOTIFICATIONS);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  // A missing dailyReflections counts as on, so it is not a change.
  it('treats a missing daily reflections flag as on', async () => {
    resetState({
      userData: {
        id: 'user1',
        notificationSettings: {
          meetings: true,
          announcements: true,
          celebrations: true,
        },
      },
    });
    const root = await render();
    await press(root, SAVE_NOTIFICATIONS);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(alertCalls()).toHaveLength(1);
  });

  // Bug kept: the other three compare against the raw stored value, so a user
  // with no stored settings always "has changes" and saves all-on defaults.
  it('saves defaults unchanged when nothing is stored', async () => {
    resetState({userData: {id: 'user1'}});
    const root = await render();
    await press(root, SAVE_NOTIFICATIONS);
    expect(updateUserNotificationSettings).toHaveBeenCalledWith({
      meetings: true,
      announcements: true,
      celebrations: true,
      dailyReflections: true,
    });
    expect(alertCalls()).toEqual([]);
  });

  it('alerts the rejection message or the fallback', async () => {
    resetState({userData: {id: 'user1'}});
    mockDispatch.mockReturnValueOnce(failWith(new Error('Offline')));
    mockDispatch.mockReturnValueOnce(failWith('plain'));
    const root = await render();
    await press(root, SAVE_NOTIFICATIONS);
    await press(root, SAVE_NOTIFICATIONS);
    expect(alertCalls()).toEqual([
      ['Error', 'Offline'],
      ['Error', 'Failed to update notification settings. Please try again.'],
    ]);
  });
});

describe('ProfileManagementScreen — editing layout', () => {
  it('keeps the layout with every editor open', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await toggleEdit(root, 'Phone Number');
    await toggleEdit(root, 'Recovery Date');
    await flipSwitch(root, 'Allow direct messages', true);
    expect(layoutHash(root)).toBe('718e975b7aec1083755cef59280ee914a06efa21');
  });

  it('keeps the layout of an empty profile while editing', async () => {
    resetState({userData: {id: 'user1'}});
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    expect(layoutHash(root)).toBe('380692d33df3ce851937e9f185a6227031145483');
  });
});
