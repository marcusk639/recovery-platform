import {
  group,
  mockDispatch,
  mockRequestPermission,
  mockState,
  ok,
  pressText,
  render,
  resetState,
  setUp,
} from '../../../../__tests__/groupSearchHarness';
import {logger} from '../../../../utils/logger';

// The split moved this screen's console calls onto the shared logger, whose
// level decides what a release build sends to Crashlytics. Expected location
// failures must stay warnings; only a failed join is an error.
setUp();

let warn: jest.SpyInstance;
let error: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(logger, 'warn');
  error = jest.spyOn(logger, 'error');
});

afterEach(() => {
  warn.mockRestore();
  error.mockRestore();
});

const contexts = (spy: jest.SpyInstance) => spy.mock.calls.map(c => c[0]);

describe('GroupSearchScreen logging', () => {
  it('a geolocation failure is a warning, never an error', async () => {
    mockState.position = {errorCode: 2};
    await render();
    expect(contexts(warn)).toEqual(['Reading the device location']);
    expect(error).not.toHaveBeenCalled();
  });

  it('a failed permission request is a warning, never an error', async () => {
    mockRequestPermission.mockRejectedValue(new Error('boom'));
    await render();
    expect(contexts(warn)).toEqual(['Requesting location permission']);
    expect(error).not.toHaveBeenCalled();
  });

  it('a failed join is an error with a static context', async () => {
    resetState({nearbyGroups: [group()]});
    const failure = {message: 'Group is full'};
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/join'
        ? {unwrap: () => Promise.reject(failure)}
        : ok,
    );
    const root = (await render()).root;
    await pressText(root, 'Join');
    expect(error.mock.calls).toEqual([['Joining a group', failure]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a successful search logs nothing', async () => {
    await render();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
