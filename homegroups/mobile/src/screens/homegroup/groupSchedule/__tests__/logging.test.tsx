import {
  act,
  asAdmin,
  byLabel,
  fail,
  mockCallable,
  mockChildProps,
  mockDispatch,
  press,
  render,
  renderHeader,
  setUp,
} from '../../../../__tests__/groupScheduleHarness';

// The split moved this screen's console.error calls onto the shared logger,
// whose level decides what a release build sends to Crashlytics. In
// development the level shows as the console method used: a skipped cached
// fetch is debug (console.log), an expected failure a warning, and only an
// unexpected one an error.
setUp();

let log: jest.SpyInstance;
let warn: jest.SpyInstance;
let error: jest.SpyInstance;

beforeEach(() => {
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  error = jest.spyOn(console, 'error').mockImplementation(() => {});
});

const contexts = (spy: jest.SpyInstance) => spy.mock.calls.map(c => c[0]);
const LOAD = 'Loading group schedule data';

describe('GroupScheduleScreen logging', () => {
  it('an unexpected load failure is an error', async () => {
    const boom = new Error('boom');
    mockDispatch.mockReturnValueOnce(fail(boom));
    await render();
    expect(error.mock.calls).toEqual([[LOAD, boom]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('an expected load failure (offline) is a warning', async () => {
    mockDispatch.mockReturnValueOnce(fail({code: 'unavailable'}));
    await render();
    expect(contexts(warn)).toEqual([LOAD]);
    expect(error).not.toHaveBeenCalled();
  });

  it('a skipped cached fetch is debug only', async () => {
    mockDispatch.mockReturnValueOnce(fail({name: 'ConditionError'}));
    await render();
    expect(contexts(log)).toEqual([LOAD]);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('a failed save is an error with its own context', async () => {
    asAdmin();
    await render();
    const boom = new Error('Day is required');
    mockDispatch.mockReturnValueOnce(fail(boom));
    await act(async () => mockChildProps.MeetingModal.onSubmit({}));
    expect(error.mock.calls).toEqual([['Saving meeting', boom]]);
  });

  it('a failed export is an error with its own context', async () => {
    asAdmin();
    await render();
    const boom = new Error('boom');
    mockCallable.mockRejectedValue(boom);
    await press(byLabel(renderHeader(), 'Export for meeting guide')[0]);
    expect(error.mock.calls).toEqual([['Exporting meeting guide', boom]]);
  });

  it('a successful load logs nothing', async () => {
    await render();
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
