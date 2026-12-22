import {
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
  calculateSobrietyTime,
  emailMatches,
  errorMessage,
  exportSummary,
  formatDateForDisplay,
  formatPhoneNumber,
  isInitialOnlyName,
  notificationSettingsChanged,
  personalValuesFrom,
  recoveryDateToSave,
  settingsValuesFrom,
  toDateOnly,
} from '../profileManagementRules';

const NOW = new Date('2024-06-01T12:00:00.000Z');
const daysBefore = (days: number) =>
  new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

describe('legal URLs', () => {
  it('points at the hosted policy pages', () => {
    expect(PRIVACY_POLICY_URL).toBe('https://homegroups-app.com/privacy');
    expect(TERMS_OF_SERVICE_URL).toBe('https://homegroups-app.com/terms');
  });
});

describe('formatDateForDisplay', () => {
  it('reads Not set for an empty value', () => {
    expect(formatDateForDisplay('')).toBe('Not set');
  });

  it('writes a long US date', () => {
    // Local noon, so the calendar day is March 15 in every time zone.
    const localNoon = new Date(2020, 2, 15, 12).toISOString();
    expect(formatDateForDisplay(localNoon)).toBe('March 15, 2020');
  });

  it('reads Invalid Date for a malformed value', () => {
    expect(formatDateForDisplay('not-a-date')).toBe('Invalid Date');
  });
});

describe('calculateSobrietyTime', () => {
  it('is empty for an empty value', () => {
    expect(calculateSobrietyTime('', NOW)).toBe('');
  });

  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [2, '2 days'],
    [30, '1 month'],
    [61, '2 months, 1 day'],
    [365, '1 year, 5 days'],
    [390, '1 year'],
    [760, '2 years, 1 month, 10 days'],
  ])('reads %i days as "%s"', (days, expected) => {
    expect(calculateSobrietyTime(daysBefore(days), NOW)).toBe(expected);
  });

  it('counts a future date as time sober', () => {
    expect(calculateSobrietyTime(daysBefore(-3), NOW)).toBe('3 days');
  });

  it('reads NaN days for a malformed value', () => {
    expect(calculateSobrietyTime('not-a-date', NOW)).toBe('NaN days');
  });

  it('defaults to the current time', () => {
    expect(calculateSobrietyTime(new Date().toISOString())).toBe('0 days');
  });
});

describe('formatPhoneNumber', () => {
  it.each([
    ['', 'Not set'],
    ['5551234567', '(555) 123-4567'],
    ['555.123.4567', '(555) 123-4567'],
    ['+1 555 123 4567', '+1 555 123 4567'],
    ['12345', '12345'],
  ])('formats "%s" as "%s"', (phone, expected) => {
    expect(formatPhoneNumber(phone)).toBe(expected);
  });
});

describe('isInitialOnlyName', () => {
  it.each([
    ['S.', true],
    ['Sam T.', false],
    ['S', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('reads %p as %p', (name, expected) => {
    expect(isInitialOnlyName(name)).toBe(expected);
  });
});

describe('toDateOnly', () => {
  it('keeps the UTC calendar date', () => {
    expect(toDateOnly(new Date('2021-06-10T23:30:00.000Z'))).toBe('2021-06-10');
    expect(toDateOnly(new Date('2021-06-10T00:30:00.000Z'))).toBe('2021-06-10');
  });
});

describe('recoveryDateToSave', () => {
  it('saves null for an empty value', () => {
    expect(recoveryDateToSave('')).toEqual({valid: true, date: null});
  });

  it('parses a stored value', () => {
    expect(recoveryDateToSave('2021-06-10')).toEqual({
      valid: true,
      date: new Date('2021-06-10'),
    });
  });

  it('rejects a malformed value', () => {
    expect(recoveryDateToSave('nope')).toEqual({valid: false});
  });
});

describe('notificationSettingsChanged', () => {
  const form = {
    meetings: false,
    announcements: true,
    celebrations: false,
    dailyReflections: false,
  };

  it('is false when every flag matches the stored value', () => {
    expect(notificationSettingsChanged(form, {...form})).toBe(false);
  });

  it('is true when one flag differs', () => {
    expect(
      notificationSettingsChanged({...form, celebrations: true}, form),
    ).toBe(true);
  });

  it('treats a missing daily reflections flag as on', () => {
    const stored = {meetings: true, announcements: true, celebrations: true};
    expect(
      notificationSettingsChanged({...stored, dailyReflections: true}, stored),
    ).toBe(false);
  });

  // Bug kept: the other three compare against the raw value.
  it('counts a missing meetings flag as a change', () => {
    const all = {...form, meetings: true, announcements: true};
    expect(
      notificationSettingsChanged(all, {...all, meetings: undefined}),
    ).toBe(true);
  });

  it('treats null or missing stored settings as empty', () => {
    expect(notificationSettingsChanged(form, null)).toBe(true);
    expect(notificationSettingsChanged(form, undefined)).toBe(true);
  });
});

describe('errorMessage', () => {
  it('prefers the error message', () => {
    expect(errorMessage(new Error('Boom'), 'fallback')).toBe('Boom');
  });

  it.each([['plain string'], [{}], [{message: ''}]])(
    'falls back for %p',
    error => {
      expect(errorMessage(error, 'fallback')).toBe('fallback');
    },
  );
});

describe('emailMatches', () => {
  it('ignores case', () => {
    expect(emailMatches('SAM@test.com', 'sam@TEST.com')).toBe(true);
  });

  it('does not trim', () => {
    expect(emailMatches('sam@test.com ', 'sam@test.com')).toBe(false);
  });
});

describe('exportSummary', () => {
  const data = {
    user: {displayName: 'Sam', email: 'sam@test.com'},
    groups: [{groupName: 'A', role: 'member'}],
    messages: {directMessageCount: 2, groupChatMessageCount: 3},
    sponsorships: [],
    meetings: {favoritedMeetingIds: ['m1']},
    treasury: {transactionCount: 0},
  };

  it('lists one line per category', () => {
    expect(exportSummary(data).split('\n')).toEqual([
      'Name: Sam',
      'Email: sam@test.com',
      'Groups: 1',
      'Direct Messages Sent: 2',
      'Group Chat Messages: 3',
      'Sponsorships: 0',
      'Favorited Meetings: 1',
      'Treasury Transactions: 0',
    ]);
  });

  it('writes Not set for a missing name or email', () => {
    const lines = exportSummary({
      ...data,
      user: {displayName: null, email: undefined},
    }).split('\n');
    expect(lines.slice(0, 2)).toEqual(['Name: Not set', 'Email: Not set']);
  });
});

describe('personalValuesFrom', () => {
  it('copies the stored values, falling back to the auth phone', () => {
    expect(
      personalValuesFrom(
        {displayName: 'Sam', sobrietyStartDate: '2020-01-01'},
        '+15550001111',
      ),
    ).toEqual({
      displayName: 'Sam',
      phoneNumber: '+15550001111',
      recoveryDate: '2020-01-01',
      initialOnly: false,
    });
  });

  it('prefers the stored phone and defaults blanks to empty strings', () => {
    expect(personalValuesFrom({phoneNumber: '555', displayName: 'S.'})).toEqual(
      {
        displayName: 'S.',
        phoneNumber: '555',
        recoveryDate: '',
        initialOnly: true,
      },
    );
    expect(personalValuesFrom({displayName: null}, null)).toEqual({
      displayName: '',
      phoneNumber: '',
      recoveryDate: '',
      initialOnly: false,
    });
  });
});

describe('settingsValuesFrom', () => {
  it('defaults sharing off and everything else on', () => {
    expect(settingsValuesFrom({})).toEqual({
      showRecoveryDate: false,
      showPhoneNumber: false,
      allowDirectMessages: true,
      meetings: true,
      announcements: true,
      celebrations: true,
      dailyReflections: true,
    });
  });

  it('turns a flag off only when stored as false', () => {
    expect(
      settingsValuesFrom({
        showSobrietyDate: true,
        showPhoneNumber: true,
        privacySettings: {allowDirectMessages: false},
        notificationSettings: {
          meetings: false,
          announcements: undefined,
          celebrations: false,
          dailyReflections: false,
        },
      }),
    ).toEqual({
      showRecoveryDate: true,
      showPhoneNumber: true,
      allowDirectMessages: false,
      meetings: false,
      announcements: true,
      celebrations: false,
      dailyReflections: false,
    });
  });
});
