import {ActivityIndicator, Image} from 'react-native';
import {
  alertCalls,
  fakeClock,
  fetchUserData,
  fullUserData,
  hasText,
  layoutHash,
  mockAuth,
  mockDispatch,
  mockGoBack,
  mockRootNavigate,
  mockState,
  press,
  render,
  resetState,
  setUp,
  switchFor,
  testIDs,
  texts,
  updateState,
} from './profileManagementHarness';

setUp();

// Bug kept: the day figure is total days mod 30, so 1,539 days reads
// "4 years, 2 months, 9 days" rather than 19 days.
const FULL_TEXTS = [
  '←',
  'Edit Profile',
  'Change Photo',
  'Personal Information',
  'Display Name',
  'Edit',
  'Sam Taylor',
  'Phone Number',
  'Edit',
  '(555) 123-4567',
  'Recovery Date',
  'Edit',
  'March 15, 2020',
  '4 years, 2 months, 9 days of sobriety',
  'Privacy Settings',
  'Share recovery date with groups',
  'Allow your recovery date to be visible to members of your home groups.',
  'Share phone number with groups',
  'Allow your phone number to be visible to members of your home groups. They will be able to call or text you directly.',
  'Allow direct messages',
  'Allow other members to send you private messages.',
  'Save Privacy Settings',
  'Notification Settings',
  'Meeting Reminders',
  'Receive notifications before your scheduled meetings.',
  'Group Announcements',
  'Receive notifications for announcements from your groups.',
  'Celebrations',
  'Receive notifications for sobriety milestones and celebrations.',
  'Daily Reflections',
  'Receive a daily recovery reflection each morning.',
  'Save Notification Settings',
  'Data & Privacy',
  'Download My Data',
  '→',
  'Delete My Account',
  '→',
  'Privacy Policy',
  '→',
  'Terms of Service',
  '→',
  'Homegroups v1.0.0',
];

describe('ProfileManagementScreen — loading', () => {
  it('shows only the loader while the auth status is loading', async () => {
    resetState({authStatus: 'loading', userData: fullUserData()});
    const root = await render();
    expect(texts(root)).toEqual(['Loading profile...']);
    const spinner = root.findByType(ActivityIndicator);
    expect(spinner.props.size).toBe('large');
    expect(spinner.props.color).toBe('#2196F3');
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('fetches the user document once when it is missing', async () => {
    resetState({userData: null});
    const root = await render();
    expect(texts(root)).toEqual(['Loading profile...']);
    expect(fetchUserData).toHaveBeenCalledTimes(1);
    expect(fetchUserData).toHaveBeenCalledWith('user1');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/fetchUserData',
      payload: 'user1',
    });
    expect(mockRootNavigate).not.toHaveBeenCalled();
  });

  it('renders the form once the user document arrives', async () => {
    resetState({userData: null});
    const root = await render();
    await updateState({userData: fullUserData()});
    expect(hasText(root, 'Edit Profile')).toBe(true);
    expect(fetchUserData).toHaveBeenCalledTimes(1);
  });

  it('sends a signed-out user to Auth without fetching', async () => {
    resetState({userData: null});
    mockAuth.currentUser = null;
    const root = await render();
    expect(mockRootNavigate).toHaveBeenCalledTimes(1);
    expect(mockRootNavigate).toHaveBeenCalledWith('Auth');
    expect(fetchUserData).not.toHaveBeenCalled();
    expect(texts(root)).toEqual(['Loading profile...']);
  });

  // Bug kept: with no auth user the effect returns before copying the user
  // document into the form, so the form shows defaults, not stored values.
  it('renders unsynced defaults when signed out but the document is cached', async () => {
    resetState({userData: fullUserData()});
    mockAuth.currentUser = null;
    const root = await render();
    expect(mockRootNavigate).toHaveBeenCalledWith('Auth');
    expect(hasText(root, 'Add Photo')).toBe(true);
    expect(root.findAllByType(Image)).toHaveLength(0);
    expect(switchFor(root, 'Share recovery date with groups').props.value).toBe(
      false,
    );
    expect(switchFor(root, 'Allow direct messages').props.value).toBe(true);
    expect(switchFor(root, 'Meeting Reminders').props.value).toBe(true);
    expect(switchFor(root, 'Daily Reflections').props.value).toBe(true);
  });
});

describe('ProfileManagementScreen — store errors', () => {
  it('alerts the store error when the status is failed', async () => {
    resetState({authStatus: 'failed', authError: 'Boom'});
    await render();
    expect(alertCalls()).toEqual([['Error', 'Boom']]);
  });

  it('does not alert an error while the status is not failed', async () => {
    resetState({authStatus: 'succeeded', authError: 'Stale'});
    await render();
    expect(alertCalls()).toEqual([]);
  });

  it('alerts again only when the error or status changes', async () => {
    resetState({authStatus: 'failed', authError: 'Boom'});
    await render();
    await updateState({userData: fullUserData()});
    expect(alertCalls()).toHaveLength(1);
    await updateState({authError: 'Again'});
    expect(alertCalls()).toEqual([
      ['Error', 'Boom'],
      ['Error', 'Again'],
    ]);
  });

  // The failed status alone does not block the form.
  it('alerts over the loader when the fetch failed with no document', async () => {
    resetState({authStatus: 'failed', authError: 'Nope', userData: null});
    const root = await render();
    expect(alertCalls()).toEqual([['Error', 'Nope']]);
    expect(texts(root)).toEqual(['Loading profile...']);
  });
});

describe('ProfileManagementScreen — display', () => {
  it('shows every stored value, in order', async () => {
    fakeClock('2024-06-01T12:00:00.000Z');
    resetState({userData: fullUserData()});
    const root = await render();
    expect(texts(root)).toEqual(FULL_TEXTS);
    const photo = root.findByType(Image);
    expect(photo.props.source).toEqual({uri: 'https://img.test/sam.jpg'});
  });

  it('keeps the same layout and styles', async () => {
    fakeClock('2024-06-01T12:00:00.000Z');
    resetState({userData: fullUserData()});
    const root = await render();
    expect(layoutHash(root)).toBe('41c9f46c0ce690c5b7284c39be7c367a2c83f70b');
  });

  it('copies the stored switches into the form', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    const value = (label: string) => switchFor(root, label).props.value;
    expect(value('Share recovery date with groups')).toBe(true);
    expect(value('Share phone number with groups')).toBe(false);
    expect(value('Allow direct messages')).toBe(false);
    expect(value('Meeting Reminders')).toBe(false);
    expect(value('Group Announcements')).toBe(true);
    expect(value('Celebrations')).toBe(false);
    expect(value('Daily Reflections')).toBe(false);
    const sw = switchFor(root, 'Share recovery date with groups');
    expect(sw.props.trackColor).toEqual({false: '#E0E0E0', true: '#90CAF9'});
    expect(sw.props.thumbColor).toBe('#2196F3');
    expect(switchFor(root, 'Allow direct messages').props.thumbColor).toBe(
      '#FFFFFF',
    );
  });

  it('defaults a sparse document to Not set, initials and switches on', async () => {
    const root = await render();
    expect(texts(root).filter(t => t === 'Not set')).toHaveLength(2);
    expect(hasText(root, 'S')).toBe(true);
    expect(hasText(root, 'Add Photo')).toBe(true);
    expect(texts(root).some(t => t.endsWith('of sobriety'))).toBe(false);
    const value = (label: string) => switchFor(root, label).props.value;
    expect(value('Share recovery date with groups')).toBe(false);
    expect(value('Share phone number with groups')).toBe(false);
    expect(value('Allow direct messages')).toBe(true);
    expect(value('Meeting Reminders')).toBe(true);
    expect(value('Group Announcements')).toBe(true);
    expect(value('Celebrations')).toBe(true);
    expect(value('Daily Reflections')).toBe(true);
  });

  it('shows U for a user with no display name', async () => {
    resetState({userData: {id: 'user1', displayName: ''}});
    const root = await render();
    expect(hasText(root, 'U')).toBe(true);
  });

  it('upper-cases the initial', async () => {
    resetState({userData: {id: 'user1', displayName: 'alex'}});
    const root = await render();
    expect(hasText(root, 'A')).toBe(true);
  });

  it('shows a number that is not 10 digits as stored', async () => {
    resetState({userData: {id: 'user1', phoneNumber: '+44 20 7946 0958'}});
    const root = await render();
    expect(hasText(root, '+44 20 7946 0958')).toBe(true);
  });

  it('formats a 10-digit number written with punctuation', async () => {
    resetState({userData: {id: 'user1', phoneNumber: '555.123.4567'}});
    const root = await render();
    expect(hasText(root, '(555) 123-4567')).toBe(true);
  });

  it('exposes no testIDs', async () => {
    resetState({userData: fullUserData()});
    const root = await render();
    expect(testIDs(root)).toEqual([]);
  });

  it('goes back from the arrow', async () => {
    const root = await render();
    await press(root, '←');
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockRootNavigate).not.toHaveBeenCalled();
  });

  it('does not refetch when the store already has the document', async () => {
    await render();
    expect(fetchUserData).not.toHaveBeenCalled();
    expect(mockState.userData).not.toBeNull();
  });
});
