import {
  failWith,
  fullUserData,
  mockCallable,
  mockDispatch,
  press,
  pressAlertButton,
  render,
  resetState,
  setUp,
  toggleEdit,
  typeInto,
} from './profileManagementHarness';
import crashlytics from '@react-native-firebase/crashlytics';

// The real utils/logger in a release build: __DEV__ false, Crashlytics
// mocked (jest.setup.js). A server error whose message quotes the user's
// email and phone must reach Crashlytics without them. The pre-split screen
// logged with console.error, so this suite describes the new code only.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

const crash = crashlytics() as unknown as {
  log: jest.Mock;
  recordError: jest.Mock;
};

const setDev = (value: boolean) => {
  (global as {__DEV__?: boolean}).__DEV__ = value;
};

const EMAIL = 'jordan.leak@example.com';
const PHONE = '(555) 010-4477';
const PII = [EMAIL, PHONE, '5550104477', 'Jordan', 'sam@test.com'];

const failure = (code: string) =>
  Object.assign(
    new Error(`User Jordan <${EMAIL}>, phone ${PHONE}, rejected (${code})`),
    {name: 'FirebaseError', code},
  );

// Every string handed to Crashlytics, errors included.
const sentToCrashlytics = () =>
  [...crash.log.mock.calls, ...crash.recordError.mock.calls]
    .flat()
    .map(a =>
      a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : String(a),
    )
    .join(' | ');

function expectNoPii() {
  const sent = sentToCrashlytics();
  for (const value of PII) {
    expect(sent).not.toContain(value);
  }
}

const deleteAccount = async (root: Root) => {
  await press(root, 'Delete My Account');
  await pressAlertButton('Continue');
  await typeInto(root, 'Enter your email to confirm', 'sam@test.com');
  await press(root, 'Delete My Account', 1);
};

describe('ProfileManagementScreen — release-build logging', () => {
  beforeEach(() => {
    resetState({userData: fullUserData()});
    setDev(false);
  });
  afterEach(() => setDev(true));

  it('records a failed deletion without the email or phone in the error', async () => {
    mockCallable.mockRejectedValue(failure('functions/internal'));
    await deleteAccount(await render());
    expect(crash.recordError).toHaveBeenCalledTimes(1);
    const recorded = crash.recordError.mock.calls[0][0] as Error;
    expect(recorded.message).toBe('Deleting account (functions/internal)');
    expect(crash.log).toHaveBeenCalledWith('Deleting account');
    expect(console.error).not.toHaveBeenCalled();
    expectNoPii();
  });

  it('records a failed phone save without the number', async () => {
    mockDispatch.mockReturnValue(failWith(failure('internal')));
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await typeInto(root, 'Your phone number', '5550104477');
    await press(root, 'Save Phone Number');
    expect(crash.recordError).toHaveBeenCalledTimes(1);
    const recorded = crash.recordError.mock.calls[0][0] as Error;
    expect(recorded.message).toBe('Updating phone number (internal)');
    expectNoPii();
  });

  it('only warns for a permission-denied deletion, without PII', async () => {
    mockCallable.mockRejectedValue(failure('functions/permission-denied'));
    await deleteAccount(await render());
    expect(crash.recordError).not.toHaveBeenCalled();
    expect(crash.log).toHaveBeenCalledTimes(1);
    expect(crash.log).toHaveBeenCalledWith(
      'WARN Deleting account (functions/permission-denied)',
    );
    expect(console.warn).not.toHaveBeenCalled();
    expectNoPii();
  });
});
