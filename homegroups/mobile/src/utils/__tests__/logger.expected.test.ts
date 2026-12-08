import crashlytics from '@react-native-firebase/crashlytics';
import {isExpectedFailure, logger} from '../logger';

// Expected failures (offline, bad input, stale permissions, ...) are logged
// as warnings, so only real bugs reach Crashlytics as non-fatal errors.

const crash = crashlytics() as unknown as {
  log: jest.Mock;
  recordError: jest.Mock;
};

const setDev = (value: boolean) => {
  (global as {__DEV__?: boolean}).__DEV__ = value;
};

const withCode = (code: string, name = 'FirebaseError') =>
  Object.assign(new Error('x'), {code, name});

describe('isExpectedFailure', () => {
  it.each([
    'unavailable',
    'deadline-exceeded',
    'cancelled',
    'resource-exhausted',
    'invalid-argument',
    'not-found',
    'already-exists',
    'permission-denied',
    'unauthenticated',
    'functions/unavailable',
    'firestore/permission-denied',
    'auth/network-request-failed',
    'auth/wrong-password',
    'auth/user-not-found',
  ])('treats %s as expected', code => {
    expect(isExpectedFailure(withCode(code))).toBe(true);
  });

  it.each([
    'internal',
    'unknown',
    'data-loss',
    'failed-precondition',
    'functions/internal',
  ])('treats %s as a real failure', code => {
    expect(isExpectedFailure(withCode(code))).toBe(false);
  });

  it('treats errors without a code, and non-errors, as real failures', () => {
    expect(isExpectedFailure(new Error('boom'))).toBe(false);
    expect(isExpectedFailure(undefined)).toBe(false);
    expect(isExpectedFailure('a string')).toBe(false);
  });

  it('reads the code off plain objects, as redux rejections are', () => {
    expect(isExpectedFailure({code: 'unavailable', message: 'x'})).toBe(true);
  });
});

describe('logger.error with expected failures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    setDev(true);
    jest.restoreAllMocks();
  });

  it('leaves only a warning breadcrumb in release builds', () => {
    setDev(false);
    logger.error('Loading group', withCode('functions/unavailable'));
    expect(crash.recordError).not.toHaveBeenCalled();
    expect(crash.log).toHaveBeenCalledWith(
      'WARN Loading group (functions/unavailable)',
    );
  });

  it('still records an unexpected code as an error', () => {
    setDev(false);
    logger.error('Loading group', withCode('functions/internal'));
    expect(crash.recordError).toHaveBeenCalledTimes(1);
  });

  it('prints an expected failure as a console warning in development', () => {
    setDev(true);
    const err = withCode('unavailable');
    logger.error('Loading group', err);
    expect(console.warn).toHaveBeenCalledWith('Loading group', err);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('treats a skipped (cached) redux fetch as debug, not a failure', () => {
    const skipped = Object.assign(new Error('skip'), {name: 'ConditionError'});
    setDev(false);
    logger.error('Loading group', skipped);
    expect(crash.recordError).not.toHaveBeenCalled();
    expect(crash.log).not.toHaveBeenCalled();
    setDev(true);
    logger.error('Loading group', skipped);
    expect(console.log).toHaveBeenCalledWith('Loading group', skipped);
  });

  it('never puts a non-machine code into the breadcrumb', () => {
    setDev(false);
    logger.error('Joining group', withCode('auth/user-not-found'));
    logger.warn('Joining group', {code: 'jane@x.com'});
    expect(JSON.stringify(crash.log.mock.calls)).not.toContain('jane');
  });
});
