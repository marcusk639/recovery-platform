import {
  buildNotificationPayload,
  buildPrivacyPayload,
  buildSponsorPayload,
  calculateSobrietyTime,
  checkInAlert,
  errorMessage,
  formatPhoneNumber,
  formatSobrietyDateForDisplay,
} from '../profileRules';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-06-15T12:00:00Z');
const daysBefore = (days: number) =>
  new Date(NOW.getTime() - days * DAY).toISOString();

describe('formatSobrietyDateForDisplay', () => {
  it('formats a date as a long US date', () => {
    expect(formatSobrietyDateForDisplay('2020-03-15T12:00:00Z')).toBe(
      'March 15, 2020',
    );
  });

  it.each([undefined, null, ''])('reads Not set for %p', value => {
    expect(formatSobrietyDateForDisplay(value)).toBe('Not set');
  });

  it('reads Invalid Date for an unparseable string', () => {
    expect(formatSobrietyDateForDisplay('soon')).toBe('Invalid Date');
  });
});

describe('calculateSobrietyTime', () => {
  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [2, '2 days'],
    [30, '1 month'],
    [31, '1 month, 1 day'],
    [61, '2 months, 1 day'],
    // Day figure is total days mod 30, not the remainder after years.
    [365, '1 year, 5 days'],
    [395, '1 year, 1 month, 5 days'],
    [730, '2 years, 10 days'],
    [800, '2 years, 2 months, 20 days'],
  ])('%s days reads "%s"', (days, expected) => {
    expect(calculateSobrietyTime(daysBefore(days), NOW)).toBe(expected);
  });

  it('counts whole days only', () => {
    expect(calculateSobrietyTime(daysBefore(1.99), NOW)).toBe('1 day');
  });

  it('counts a future date as the distance to it', () => {
    expect(calculateSobrietyTime(daysBefore(-3), NOW)).toBe('3 days');
  });

  it.each([undefined, null, '', 'garbage'])('is blank for %p', value => {
    expect(calculateSobrietyTime(value, NOW)).toBe('');
  });

  it('measures against the current time by default', () => {
    const lastWeek = new Date(Date.now() - 7.5 * DAY).toISOString();
    expect(calculateSobrietyTime(lastWeek)).toBe('7 days');
  });
});

describe('formatPhoneNumber', () => {
  it.each([
    ['5551234567', '(555) 123-4567'],
    ['(555) 123.4567', '(555) 123-4567'],
    ['+44 20 7946 0958', '+44 20 7946 0958'],
    ['555', '555'],
    ['', 'Not set'],
  ])('%p reads %p', (phone, expected) => {
    expect(formatPhoneNumber(phone)).toBe(expected);
  });
});

describe('buildPrivacyPayload', () => {
  const stored = {
    showSobrietyDate: true,
    showPhoneNumber: false,
    privacySettings: {allowDirectMessages: false},
  };

  it.each([
    ['showSobrietyDate', {showSobrietyDate: false}],
    ['showPhoneNumber', {showPhoneNumber: true}],
    ['allowDirectMessages', {allowDirectMessages: true}],
  ] as const)('negates %s and keeps the other two', (setting, change) => {
    expect(buildPrivacyPayload(stored, setting)).toEqual({
      showSobrietyDate: true,
      showPhoneNumber: false,
      allowDirectMessages: false,
      ...change,
    });
  });

  it('defaults to hidden date and phone, messages allowed', () => {
    expect(buildPrivacyPayload({}, 'allowDirectMessages')).toEqual({
      showSobrietyDate: false,
      showPhoneNumber: false,
      allowDirectMessages: false,
    });
  });
});

describe('buildNotificationPayload', () => {
  it('sets the changed value and keeps the stored others', () => {
    const stored = {
      notificationSettings: {
        meetings: false,
        announcements: false,
        celebrations: true,
        dailyReflections: false,
      },
    };
    expect(buildNotificationPayload(stored, 'celebrations', false)).toEqual({
      meetings: false,
      announcements: false,
      celebrations: false,
      dailyReflections: false,
    });
  });

  it('defaults missing values to true, with or without user data', () => {
    const expected = {
      meetings: false,
      announcements: true,
      celebrations: true,
      dailyReflections: true,
    };
    expect(buildNotificationPayload(null, 'meetings', false)).toEqual(expected);
    expect(
      buildNotificationPayload({notificationSettings: null}, 'meetings', false),
    ).toEqual(expected);
  });
});

describe('buildSponsorPayload', () => {
  it('keeps the stored requirements and bio', () => {
    const stored = {
      sponsorSettings: {isAvailable: false, requirements: ['x'], bio: 'b'},
    };
    expect(buildSponsorPayload(stored, true)).toEqual({
      isAvailable: true,
      requirements: ['x'],
      bio: 'b',
    });
  });

  it('defaults the requirements and bio', () => {
    expect(buildSponsorPayload(undefined, false)).toEqual({
      isAvailable: false,
      requirements: ['30 days sober', 'Work the steps'],
      bio: '',
    });
  });
});

describe('checkInAlert', () => {
  it.each([
    [3, true, ['Day 3!', "You're on a 3-day streak!"]],
    [1, true, ['Day 1!', 'Great start! Keep showing up.']],
    [
      4,
      false,
      [
        'Already checked in',
        "You've already checked in today. See you tomorrow!",
      ],
    ],
  ])('streak %s, new day %s', (currentStreak, isNewDay, expected) => {
    expect(checkInAlert({currentStreak, isNewDay})).toEqual(expected);
  });
});

describe('errorMessage', () => {
  it('uses the error message when there is one', () => {
    expect(errorMessage(new Error('boom'), 'fallback')).toBe('boom');
  });

  it.each([['a string'], [new Error('')], [{code: 'x'}]])(
    'falls back for %p',
    error => {
      expect(errorMessage(error, 'fallback')).toBe('fallback');
    },
  );
});
