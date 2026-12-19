import {
  byTestID,
  daysAgo,
  fakeClock,
  fullUserData,
  has,
  layoutHash,
  mockFlags,
  render,
  resetState,
  setUp,
  texts,
} from './profileScreenHarness';

// Characterization tests: pin what ProfileScreen renders from the user's data,
// and its layout, before the screen is split.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

const allFlagsOn = () =>
  Object.keys(mockFlags).forEach(k => (mockFlags[k] = true));
const renderWith = (
  userData: Record<string, unknown>,
  flags: Record<string, boolean> = {},
) => {
  resetState({userData: {id: 'user1', ...userData}});
  Object.assign(mockFlags, flags);
  return render();
};
const soberTime = (root: Root) => {
  const all = texts(root);
  const label = all.indexOf('Sober Time:');
  return label === -1 ? undefined : all[label + 1];
};
const testIDsInOrder = (root: Root) =>
  root
    .findAll(n => typeof n.type === 'string' && n.props.testID)
    .map(n => n.props.testID);

const SOBER = '6 years, 8 months, 29 days';
const FULL_TEXTS = [
  'Change Photo', 'Sam T.', 'sam@test.com', 'Sober Time:', SOBER,
  'Display Name', 'Edit', 'Sam T.',
  'Phone Number', 'Edit', '(555) 123-4567',
  'Sobriety Date', 'Edit', 'March 15, 2020',
  'Sobriety Journey', SOBER, 'View milestones & progress',
  '0', 'Day Streak', '0', 'Longest', 'Check In Today',
  'Gratitude Journal', 'Record daily gratitudes',
  "Today's Reflection", 'Daily reflection & group thought',
  'Privacy Settings',
  'Show Sobriety Time/Date', 'Allow others to see your sobriety time/date in groups',
  'Show Phone Number', 'Allow group members to see your phone number',
  'Allow Direct Messages', 'Allow members to send you direct messages',
  'Notification Settings',
  'Meeting Reminders', 'Receive notifications about upcoming meetings',
  'Group Announcements', 'Receive notifications about group announcements',
  'Celebrations', 'Receive notifications about member celebrations',
  'Daily Reflection', 'Receive a morning recovery thought at 7 AM',
  'Sponsorship',
  'Available to sponsor', "Indicate if you're available to sponsor others",
  'View My Sponsorships', 'Manage your sponsor and sponsee relationships',
  'Daily Engagement',
  'Gratitude Journal', 'Record up to 3 daily gratitudes',
  'Daily Streak', 'Track your consecutive check-ins',
  'Step Work', 'Track your progress through the 12 steps',
  'Account', 'Sign Out',
  'Homegroups v1.0.0', 'Privacy Policy', '•', 'Terms of Service',
]; // prettier-ignore

describe('ProfileScreen — header', () => {
  it('shows the name, email and photo with a Change Photo button', async () => {
    const root = await renderWith(fullUserData());
    expect(texts(byTestID(root, 'profile-display-name')[0])).toEqual([
      'Sam T.',
    ]);
    expect(texts(byTestID(root, 'profile-email')[0])).toEqual(['sam@test.com']);
    const images = root.findAll(n => n.type === 'Image');
    expect(images).toHaveLength(1);
    expect(images[0].props.source).toEqual({uri: 'https://img.test/sam.jpg'});
    expect(texts(root)).toContain('Change Photo');
  });

  it('shows an initial placeholder and Add Photo without a photo', async () => {
    const root = await renderWith({displayName: 'sam', photoURL: null});
    expect(root.findAll(n => n.type === 'Image')).toHaveLength(0);
    expect(texts(root).slice(0, 2)).toEqual(['S', 'Add Photo']);
  });
});

describe('ProfileScreen — field values', () => {
  it.each([
    ['5551234567', '(555) 123-4567'],
    ['555-123-4567', '(555) 123-4567'],
    ['+1 555 123 4567', '+1 555 123 4567'],
    ['12345', '12345'],
  ])('formats phone %s as %s', async (phoneNumber, shown) => {
    const root = await renderWith({phoneNumber});
    const all = texts(root);
    expect(all[all.indexOf('Phone Number') + 2]).toBe(shown);
  });

  it('reads Not set for an empty phone number', async () => {
    const root = await renderWith({phoneNumber: ''});
    const all = texts(root);
    expect(all[all.indexOf('Phone Number') + 2]).toBe('Not set');
  });

  it('shows the sobriety date as a long US date', async () => {
    const root = await renderWith({sobrietyStartDate: '2020-03-15T12:00:00Z'});
    const all = texts(root);
    expect(all[all.indexOf('Sobriety Date') + 2]).toBe('March 15, 2020');
  });

  it('shows Invalid Date and a blank sober time for an unparseable date', async () => {
    const root = await renderWith({sobrietyStartDate: 'not a date'});
    const all = texts(root);
    expect(all[all.indexOf('Sobriety Date') + 2]).toBe('Invalid Date');
    expect(soberTime(root)).toBe('');
    // The tracker card still renders, with an empty time.
    expect(has(root, 'profile-sobriety-tracker-button')).toBe(true);
  });
});

describe('ProfileScreen — sober time', () => {
  // Days are counted as whole 24h periods; months are 30 days and years 365,
  // and the day figure is total days mod 30, not what is left after the
  // years and months (365 days reads "1 year, 5 days").
  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [29, '29 days'],
    [30, '1 month'],
    [31, '1 month, 1 day'],
    [60, '2 months'],
    [365, '1 year, 5 days'],
    [366, '1 year, 6 days'],
    [400, '1 year, 1 month, 10 days'],
    [730, '2 years, 10 days'],
    [800, '2 years, 2 months, 20 days'],
    // A future date counts the distance forward.
    [-10.5, '10 days'],
  ])('%s days ago reads "%s"', async (days, shown) => {
    const root = await renderWith({sobrietyStartDate: daysAgo(days)});
    expect(soberTime(root)).toBe(shown);
    const card = byTestID(root, 'profile-sobriety-tracker-button')[0];
    expect(texts(card)).toEqual([
      'Sobriety Journey',
      shown,
      'View milestones & progress',
    ]);
  });

  it('hides sober time and the tracker card without a date', async () => {
    const root = await renderWith({sobrietyStartDate: null});
    expect(soberTime(root)).toBeUndefined();
    expect(has(root, 'profile-sobriety-tracker-button')).toBe(false);
  });
});

describe('ProfileScreen — full layout', () => {
  it('renders every text in order for a fully set-up profile', async () => {
    // 2,459 days after the fixture's 2020-03-15 sobriety date.
    fakeClock('2026-12-08T12:00:00.000Z');
    const root = await renderWith(fullUserData());
    expect(texts(root)).toEqual(FULL_TEXTS);
  });

  it('renders the shipped testIDs in order, with the gratitude journal twice', async () => {
    const root = await renderWith(fullUserData());
    expect(testIDsInOrder(root)).toEqual([
      'profile-screen',
      'profile-scroll-view',
      'profile-display-name',
      'profile-email',
      'profile-sobriety-tracker-button',
      'profile-streak-card',
      'profile-check-in-button',
      'profile-gratitude-journal-button',
      'profile-daily-reflection-button',
      'profile-my-sponsorships-button',
      'profile-gratitude-journal-button',
      'profile-check-in-streak-button',
      'profile-step-tracker-button',
      'profile-sign-out-button',
    ]);
  });

  it('adds the flag-gated rows in place when every flag is on', async () => {
    resetState({userData: fullUserData()});
    allFlagsOn();
    const root = await render();
    expect(testIDsInOrder(root).slice(4, 12)).toEqual([
      'profile-recovery-journey-button',
      'profile-sobriety-tracker-button',
      'profile-streak-card',
      'profile-check-in-button',
      'profile-gratitude-journal-button',
      'profile-daily-reflection-button',
      'profile-literature-button',
      'profile-sobriety-calculator-button',
    ]);
  });

  it('hides the daily reflection row when its flag is off', async () => {
    const root = await renderWith(fullUserData(), {
      SHOW_V4_CONTENT_DAILY_REFLECTION: false,
    });
    expect(has(root, 'profile-daily-reflection-button')).toBe(false);
  });

  // Hashes of every host node's type, testID, flattened style and icon. A
  // change here means the screen no longer looks the same.
  it.each([
    ['a full profile', 'shipped', '65c1655506b426362d7020d59fbb37b5bc7df579'],
    ['a full profile', 'all on', '32ce11291ff05fcbfab2b31929c8bf512dc23268'],
    ['no user', 'shipped', '3eaa868b95234dabd299399778810b6118ec9019'],
  ])('keeps the layout for %s with %s flags', async (who, flags, hash) => {
    resetState(
      who === 'no user'
        ? {user: null, userData: null}
        : {userData: fullUserData()},
    );
    if (flags === 'all on') {
      allFlagsOn();
    }
    const root = await render();
    expect(layoutHash(root)).toBe(hash);
  });
});
