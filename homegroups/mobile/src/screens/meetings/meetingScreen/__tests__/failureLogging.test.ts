import crashlytics from '@react-native-firebase/crashlytics';
import {logger} from '../../../../utils/logger';
import {logFixError, logGroupFetchError} from '../failureLogging';

const releaseCrashlytics = crashlytics() as unknown as {
  log: jest.Mock;
  recordError: jest.Mock;
};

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

describe('logFixError', () => {
  it.each([
    [1, 'permission denied'],
    [2, 'position unavailable'],
    [3, 'timeout'],
  ])('warns for geolocation code %d (%s)', code => {
    const failure = {code, message: 'x'};
    logFixError(failure);
    expect(warn).toHaveBeenCalledWith('Getting the device location', failure);
    expect(error).not.toHaveBeenCalled();
  });

  it('reports anything else as an error', () => {
    const failure = new Error('native module missing');
    logFixError(failure);
    expect(error).toHaveBeenCalledWith('Getting the device location', failure);
    logFixError({code: 4});
    expect(error).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends an expected failure to Crashlytics as a breadcrumb only', () => {
    (global as {__DEV__: boolean}).__DEV__ = false;
    logFixError({code: 3, message: 'timeout'});
    expect(releaseCrashlytics.log).toHaveBeenCalledWith(
      'WARN Getting the device location',
    );
    expect(releaseCrashlytics.recordError).not.toHaveBeenCalled();
  });

  it('records an unexpected failure as a non-fatal in release', () => {
    (global as {__DEV__: boolean}).__DEV__ = false;
    logFixError(new Error('native module missing'));
    expect(releaseCrashlytics.recordError).toHaveBeenCalledTimes(1);
  });
});

describe('logGroupFetchError', () => {
  it('warns for the thunk rejection string, which carries no error code', () => {
    logGroupFetchError('Failed to get document because the client is offline.');
    expect(warn).toHaveBeenCalledWith(
      'Loading the group for a meeting',
      'Failed to get document because the client is offline.',
    );
    expect(error).not.toHaveBeenCalled();
  });

  it('keeps a rejection string out of Crashlytics non-fatals in release', () => {
    (global as {__DEV__: boolean}).__DEV__ = false;
    logGroupFetchError('Group not found');
    expect(releaseCrashlytics.recordError).not.toHaveBeenCalled();
    expect(releaseCrashlytics.log).toHaveBeenCalledWith(
      'WARN Loading the group for a meeting',
    );
  });

  it('reports a thrown error, letting the logger downgrade a skipped fetch', () => {
    const bug = new TypeError('x is undefined');
    logGroupFetchError(bug);
    expect(error).toHaveBeenCalledWith('Loading the group for a meeting', bug);
    const skipped = Object.assign(new Error('skipped'), {
      name: 'ConditionError',
    });
    (global as {__DEV__: boolean}).__DEV__ = false;
    logGroupFetchError(skipped);
    expect(releaseCrashlytics.recordError).not.toHaveBeenCalled();
  });
});
