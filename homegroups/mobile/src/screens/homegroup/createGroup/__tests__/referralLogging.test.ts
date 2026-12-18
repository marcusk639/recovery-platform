import crashlytics from '@react-native-firebase/crashlytics';
import {logger} from '../../../../utils/logger';
import {logReferralError} from '../referralLogging';

const releaseCrashlytics = crashlytics() as unknown as {
  log: jest.Mock;
  recordError: jest.Mock;
};

const failure = (code: string) => Object.assign(new Error('refused'), {code});

let warn: jest.SpyInstance;
let error: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  warn = jest.spyOn(logger, 'warn');
  error = jest.spyOn(logger, 'error');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  (global as {__DEV__: boolean}).__DEV__ = true;
  jest.restoreAllMocks();
});

describe('logReferralError', () => {
  // The codes applyReferralCode throws for a code the user typed.
  it.each([
    'functions/failed-precondition',
    'failed-precondition',
    'functions/invalid-argument',
    'functions/not-found',
    'functions/already-exists',
  ])('warns for a refused code (%s)', code => {
    const refused = failure(code);
    logReferralError(refused);
    expect(warn).toHaveBeenCalledWith('Applying referral code', refused);
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['an internal error', failure('functions/internal')],
    ['an error without a code', new Error('boom')],
    ['a non-error', 'boom'],
    [
      'a refusal code from another service',
      failure('auth/failed-precondition'),
    ],
  ])('reports %s as an error', (_label, thrown) => {
    logReferralError(thrown);
    expect(error).toHaveBeenCalledWith('Applying referral code', thrown);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps an inactive or own code out of Crashlytics non-fatals in release', () => {
    (global as {__DEV__: boolean}).__DEV__ = false;
    logReferralError(failure('functions/failed-precondition'));
    expect(releaseCrashlytics.recordError).not.toHaveBeenCalled();
    expect(releaseCrashlytics.log).toHaveBeenCalledWith(
      'WARN Applying referral code',
    );
  });

  it('records an unexpected failure as a non-fatal in release', () => {
    (global as {__DEV__: boolean}).__DEV__ = false;
    logReferralError(failure('functions/internal'));
    expect(releaseCrashlytics.recordError).toHaveBeenCalledTimes(1);
  });
});
