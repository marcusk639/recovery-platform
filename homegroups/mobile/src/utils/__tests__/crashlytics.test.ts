/**
 * The Crashlytics helpers' calls on the jest.setup.js crashlytics mock.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. Crashlytics is not in the operation log, so these pin
 * the method, its arguments and the swallowed failures.
 */
import crashlyticsHelpers, {
  logApiCall,
  logError,
  logMessage,
  logScreenView,
  logUserAction,
  setAttribute,
  setAttributes,
  testCrash,
} from '../crashlytics';

const crashlyticsModule = require('@react-native-firebase/crashlytics');
const mockCrashlytics = crashlyticsModule();

beforeEach(() => {
  jest.clearAllMocks();
});

describe('logError', () => {
  it('logs the context line and then records the error', () => {
    const error = new Error('boom');

    logError(error, 'GroupChat.send');

    expect(mockCrashlytics.log).toHaveBeenCalledWith(
      'Error context: GroupChat.send',
    );
    expect(mockCrashlytics.recordError).toHaveBeenCalledWith(error);
    expect(mockCrashlytics.log.mock.invocationCallOrder[0]).toBeLessThan(
      mockCrashlytics.recordError.mock.invocationCallOrder[0],
    );
  });

  it('records the error with no log line when there is no context', () => {
    const error = new Error('boom');

    logError(error);

    expect(mockCrashlytics.log).not.toHaveBeenCalled();
    expect(mockCrashlytics.recordError).toHaveBeenCalledTimes(1);
    expect(mockCrashlytics.recordError.mock.calls[0]).toEqual([error]);
  });

  it('swallows a Crashlytics failure', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCrashlytics.recordError.mockImplementationOnce(() => {
      throw new Error('native down');
    });

    expect(() => logError(new Error('boom'))).not.toThrow();
    expect(spy).toHaveBeenCalledWith(
      'Failed to log error to Crashlytics:',
      expect.any(Error),
    );
    spy.mockRestore();
  });
});

describe('log lines', () => {
  it('logMessage logs the message as given', () => {
    logMessage('hello');
    expect(mockCrashlytics.log.mock.calls).toEqual([['hello']]);
  });

  it('logScreenView, logUserAction and logApiCall prefix their line', () => {
    logScreenView('Profile');
    logUserAction('tap check-in');
    logApiCall('/groups');
    logApiCall('/groups', 'POST');

    expect(mockCrashlytics.log.mock.calls).toEqual([
      ['Screen: Profile'],
      ['User action: tap check-in'],
      ['API call: GET /groups'],
      ['API call: POST /groups'],
    ]);
  });

  it('swallows a failed log', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCrashlytics.log.mockImplementation(() => {
      throw new Error('native down');
    });

    expect(() => logMessage('x')).not.toThrow();
    expect(() => logScreenView('x')).not.toThrow();
    expect(() => logUserAction('x')).not.toThrow();
    expect(() => logApiCall('x')).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(4);

    mockCrashlytics.log.mockReset();
    spy.mockRestore();
  });
});

describe('attributes', () => {
  it('setAttribute passes the key and value', async () => {
    await setAttribute('groupId', 'g1');
    expect(mockCrashlytics.setAttribute.mock.calls).toEqual([
      ['groupId', 'g1'],
    ]);
  });

  it('setAttributes passes the object as given', async () => {
    await setAttributes({screen: 'Profile', tier: 'free'});
    expect(mockCrashlytics.setAttributes.mock.calls).toEqual([
      [{screen: 'Profile', tier: 'free'}],
    ]);
  });

  it('swallows a rejected attribute write', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCrashlytics.setAttribute.mockRejectedValueOnce(new Error('x'));
    mockCrashlytics.setAttributes.mockRejectedValueOnce(new Error('x'));

    await expect(setAttribute('a', 'b')).resolves.toBeUndefined();
    await expect(setAttributes({a: 'b'})).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe('testCrash', () => {
  it('asks Crashlytics to crash', () => {
    testCrash();
    expect(mockCrashlytics.crash).toHaveBeenCalledTimes(1);
  });
});

it('exports the same helpers on the default object', () => {
  expect(crashlyticsHelpers).toEqual({
    logError,
    logMessage,
    setAttribute,
    setAttributes,
    logScreenView,
    logUserAction,
    logApiCall,
    testCrash,
  });
});
