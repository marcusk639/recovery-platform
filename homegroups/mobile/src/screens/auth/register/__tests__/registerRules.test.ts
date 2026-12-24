import {
  allClear,
  buildRegistration,
  credentialErrors,
  displayNameError,
  formatDateForDisplay,
  NO_ERRORS,
  publicDisplayName,
  registrationErrorMessage,
  RegistrationForm,
  TERMS_ERROR,
  termsError,
  toIsoDay,
} from '../registerRules';

describe('credentialErrors', () => {
  it('is clear for a valid email and matching password', () => {
    expect(
      credentialErrors('test@example.com', 'abcdefg1', 'abcdefg1'),
    ).toEqual({email: '', password: '', confirmPassword: ''});
  });

  it('reports every field at once', () => {
    expect(credentialErrors('', '', 'x')).toEqual({
      email: 'Email is required',
      password: 'Password is required',
      confirmPassword: 'Passwords do not match',
    });
  });

  it('compares the confirmation exactly', () => {
    expect(
      credentialErrors('test@example.com', 'abcdefg1', 'abcdefg1 ')
        .confirmPassword,
    ).toBe('Passwords do not match');
  });
});

describe('displayNameError', () => {
  it.each([
    ['', 'Name is required'],
    [' \t ', 'Name is required'],
    ['J', ''],
    [' J ', ''],
  ])('%p -> %p', (name, message) => {
    expect(displayNameError(name)).toBe(message);
  });
});

describe('termsError', () => {
  it.each([
    [false, false, TERMS_ERROR],
    [true, false, TERMS_ERROR],
    [false, true, TERMS_ERROR],
    [true, true, ''],
  ])('terms %p privacy %p', (t, p, message) => {
    expect(termsError(t, p)).toBe(message);
  });
});

describe('allClear', () => {
  it('is true only when every message is empty', () => {
    expect(allClear(NO_ERRORS)).toBe(true);
    expect(allClear({})).toBe(true);
    expect(allClear({email: '', terms: 'x'})).toBe(false);
  });
});

describe('publicDisplayName', () => {
  it.each([
    ['Sam', false, 'Sam'],
    ['Sam', true, 'S.'],
    ['sam', true, 's.'],
    [' Sam', true, ' .'],
    ['', true, '.'],
  ])('%p (initial only %p) -> %p', (name, initial, shown) => {
    expect(publicDisplayName(name, initial)).toBe(shown);
  });
});

describe('buildRegistration', () => {
  const form: RegistrationForm = {
    email: 'test@example.com',
    password: 'abcdefg1',
    displayName: 'Sam',
    useInitialOnly: false,
    recoveryDate: '',
    showRecoveryDate: false,
    allowDirectMessages: true,
    agreeToTerms: true,
    agreeToPrivacyPolicy: true,
  };

  it('maps an empty recovery date to undefined', () => {
    expect(buildRegistration(form)).toEqual({
      email: 'test@example.com',
      password: 'abcdefg1',
      displayName: 'Sam',
      recoveryDate: undefined,
      privacySettings: {showRecoveryDate: false, allowDirectMessages: true},
      agreeToTerms: true,
      agreeToPrivacyPolicy: true,
    });
  });

  it('passes the date and settings through, initial applied', () => {
    expect(
      buildRegistration({
        ...form,
        useInitialOnly: true,
        recoveryDate: '2020-05-15',
        showRecoveryDate: true,
        allowDirectMessages: false,
      }),
    ).toMatchObject({
      displayName: 'S.',
      recoveryDate: '2020-05-15',
      privacySettings: {showRecoveryDate: true, allowDirectMessages: false},
    });
  });
});

describe('registrationErrorMessage', () => {
  const generic = 'Registration failed. Please try again.';
  it.each([
    [
      new Error('auth/email-already-in-use'),
      'This email is already registered. Please use a different email or sign in.',
    ],
    [new Error('auth/invalid-email'), 'The email address is not valid.'],
    [
      new Error('auth/weak-password'),
      'The password is too weak. Please choose a stronger password.',
    ],
    [new Error('other'), generic],
    ['email-already-in-use', generic],
    [undefined, generic],
  ])('%p', (error, message) => {
    expect(registrationErrorMessage(error)).toBe(message);
  });
});

describe('toIsoDay', () => {
  it('takes the UTC calendar day', () => {
    expect(toIsoDay(new Date(Date.UTC(2020, 4, 15, 23, 59)))).toBe(
      '2020-05-15',
    );
    expect(toIsoDay(new Date(Date.UTC(2020, 0, 1, 0, 0)))).toBe('2020-01-01');
  });
});

describe('formatDateForDisplay', () => {
  it('keeps an empty string empty', () => {
    expect(formatDateForDisplay('')).toBe('');
  });

  it('formats as a long US date', () => {
    expect(formatDateForDisplay('2020-05-15T12:00:00Z')).toMatch(
      /^May 1[45], 2020$/,
    );
  });

  it('shows Invalid Date for an unparseable string', () => {
    expect(formatDateForDisplay('not a date')).toBe('Invalid Date');
  });
});
