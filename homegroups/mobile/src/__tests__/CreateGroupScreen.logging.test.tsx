import crashlytics from '@react-native-firebase/crashlytics';
import {
  act,
  callProp,
  fillMeeting,
  flush,
  logger,
  mockCallable,
  mockNavigate,
  next,
  pickLocation,
  render,
  setUp,
  submit,
  submitted,
  toStep2,
  typeInto,
} from './createGroupHarness';

// Pins the split screen's logging: it goes through utils/logger with fixed
// contexts and never carries what the user typed or picked. The pre-split
// screen logged with console.log and console.warn, so this suite describes
// the new code only.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

// Every group, meeting, place, code and payment value the flow enters.
const PII = [
  'Serenity',
  'A friendly group',
  'Hall',
  '1 Elm Street',
  'Springfield',
  '62704',
  '39.78',
  'Main Street',
  'ABC12',
  'abc12',
  'pm_1',
];

const dump = (calls: unknown[][]) =>
  calls
    .flat()
    .map(a =>
      a instanceof Error
        ? `${a.name} ${a.message} ${a.stack}`
        : JSON.stringify(a) ?? String(a),
    )
    .join(' | ');

const expectNoPII = (calls: unknown[][]) => {
  const logged = dump(calls);
  for (const value of PII) {
    expect(logged).not.toContain(value);
  }
};

let logError: jest.SpyInstance;
let logWarn: jest.SpyInstance;
let logDebug: jest.SpyInstance;
const spyAll = () => {
  logError = jest.spyOn(logger, 'error').mockImplementation(() => {});
  logWarn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  logDebug = jest.spyOn(logger, 'debug').mockImplementation(() => {});
};

/** Steps 1-4 with a referral code, then Create Group and success. */
async function createWithReferral(root: Root) {
  await toStep2(root);
  await fillMeeting(root);
  await next(root);
  await typeInto(root, 'e.g. JOHN2024', 'abc12');
  await next(root);
  await submit(root);
  await act(async () => {
    await submitted().onSuccess({id: 'g1', name: 'Serenity'});
    await flush();
  });
}

describe('CreateGroupScreen — logging', () => {
  it('logs a failed referral code with a fixed context and still opens the group', async () => {
    spyAll();
    const failure = Object.assign(new Error('Code ABC12 is invalid'), {
      code: 'functions/internal',
    });
    mockCallable.mockRejectedValue(failure);
    const root = await render();
    await createWithReferral(root);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith('Applying referral code', failure);
    expect(logWarn).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expectNoPII(logError.mock.calls.map(([context]) => [context]));
  });

  it('warns, not errors, when the referral code is inactive or the user’s own', async () => {
    spyAll();
    const failure = Object.assign(new Error('refused'), {
      code: 'functions/failed-precondition',
    });
    mockCallable.mockRejectedValue(failure);
    const root = await render();
    await createWithReferral(root);
    expect(logWarn.mock.calls).toEqual([['Applying referral code', failure]]);
    expect(logError).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('reports an expected referral failure as a warning in development', async () => {
    const failure = Object.assign(new Error('not found'), {
      code: 'functions/not-found',
    });
    mockCallable.mockRejectedValue(failure);
    const root = await render();
    await createWithReferral(root);
    const warn = console.warn as unknown as jest.Mock;
    const error = console.error as unknown as jest.Mock;
    expect(warn.mock.calls).toEqual([['Applying referral code', failure]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('logs only fixed debug contexts on a successful creation', async () => {
    spyAll();
    const root = await render();
    await createWithReferral(root);
    expect(logDebug.mock.calls).toEqual([
      ['Checking the meeting address after a place pick'],
      ['Payment method created'],
    ]);
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).not.toHaveBeenCalled();
    expectNoPII(logDebug.mock.calls);
  });

  it('logs the street fallback without the meeting', async () => {
    spyAll();
    const root = await render();
    await toStep2(root);
    await callProp('DayPicker', 'onSelectDay', 'monday');
    await pickLocation({address: 'Main Street, Springfield'});
    await pickLocation({city: 'Springfield'});
    await pickLocation({address: '1 Elm Street', city: 'Springfield'});
    expect(logDebug.mock.calls).toEqual([
      ['Checking the meeting address after a place pick'],
      ['Checking the meeting address after a place pick'],
      ['Checking the meeting address after a place pick'],
      ['Setting the meeting address from its street'],
    ]);
    expectNoPII(logDebug.mock.calls);
  });

  // The real logger's release path: what leaves the device goes to
  // Crashlytics, and the server's message can quote what the user entered.
  describe('in a release build', () => {
    const crash = crashlytics() as unknown as {
      log: jest.Mock;
      recordError: jest.Mock;
    };
    const QUOTED = ['jane.doe@example.com', '555-867-5309', '42 Wallaby Way'];
    const quotingFailure = (code: string) =>
      Object.assign(
        new Error(
          `Code ABC12 for jane.doe@example.com (555-867-5309), meeting at 42 Wallaby Way`,
        ),
        {code},
      );

    beforeEach(() => {
      (global as {__DEV__: boolean}).__DEV__ = false;
    });
    afterEach(() => {
      (global as {__DEV__: boolean}).__DEV__ = true;
    });

    it.each([
      ['an unexpected failure', 'functions/internal', 1],
      ['a refused code', 'functions/failed-precondition', 0],
    ])(
      'sends nothing the server quoted to Crashlytics for %s',
      async (_label, code, nonFatals) => {
        mockCallable.mockRejectedValue(quotingFailure(code));
        const root = await render();
        await createWithReferral(root);
        expect(crash.recordError).toHaveBeenCalledTimes(nonFatals);
        expect(crash.log).toHaveBeenCalled();
        const sent = dump([
          ...crash.log.mock.calls,
          ...crash.recordError.mock.calls,
        ]);
        for (const value of [...QUOTED, ...PII]) {
          expect(sent).not.toContain(value);
        }
        expect(mockNavigate).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('never writes to the console directly', async () => {
    const root = await render();
    await createWithReferral(root);
    const log = console.log as unknown as jest.Mock;
    // logger.debug prints its context in development, and nothing else.
    expect(log.mock.calls).toEqual([
      ['Checking the meeting address after a place pick'],
      ['Payment method created'],
    ]);
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
