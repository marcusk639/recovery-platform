import {Linking} from 'react-native';
import {
  failWith,
  fullUserData,
  logger,
  mockAuth,
  mockCallable,
  mockDispatch,
  mockLaunchImageLibrary,
  mockPutFile,
  press,
  pressAlertButton,
  render,
  resetState,
  setUp,
  STORED_RECOVERY_DATE,
  toggleEdit,
  typeInto,
} from './profileManagementHarness';

// Pins the split screen's logging: failures go through utils/logger with a
// fixed context and never carry the user's details. The pre-split screen
// logged with console.error, so this suite describes the new code only.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

// Every name, email, phone and date the fixture or the drafts put on screen.
const PII = [
  'Sam',
  'sam@test.com',
  'Sam@Test.com',
  '5551234567',
  '(555) 123-4567',
  '2020-03-15',
  STORED_RECOVERY_DATE,
  'March 15, 2020',
  'Alex Bee',
  '5559876543',
];
const failure = Object.assign(new Error('internal'), {code: 'internal'});

let logError: jest.SpyInstance;
let logWarn: jest.SpyInstance;
beforeEach(() => {
  logError = jest.spyOn(logger, 'error').mockImplementation(() => {});
  logWarn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  resetState({userData: fullUserData()});
});

const dump = (args: unknown[]) =>
  args
    .map(a =>
      a instanceof Error
        ? `${a.name} ${a.message} ${a.stack}`
        : JSON.stringify(a) ?? String(a),
    )
    .join(' | ');

function expectOneCleanLog(context: string) {
  expect(logError).toHaveBeenCalledTimes(1);
  expect(logError).toHaveBeenCalledWith(context, expect.anything());
  expect(logWarn).not.toHaveBeenCalled();
  const logged = dump(logError.mock.calls[0]);
  for (const value of PII) {
    expect(logged).not.toContain(value);
  }
}

const save = async (root: Root, field: string, input: string, v: string) => {
  await toggleEdit(root, field);
  await typeInto(root, input, v);
};

describe('ProfileManagementScreen — failure logging', () => {
  beforeEach(() => mockDispatch.mockReturnValue(failWith(failure)));

  it('logs a failed display name save without the name', async () => {
    const root = await render();
    await save(root, 'Display Name', 'Your name or nickname', 'Alex Bee');
    await press(root, 'Save Name');
    expectOneCleanLog('Updating display name');
  });

  it('logs a failed phone save without the number', async () => {
    const root = await render();
    await save(root, 'Phone Number', 'Your phone number', '5559876543');
    await press(root, 'Save Phone Number');
    expectOneCleanLog('Updating phone number');
  });

  it('logs a failed recovery date save without the date', async () => {
    const root = await render();
    await toggleEdit(root, 'Recovery Date');
    await press(root, 'Save Date');
    expectOneCleanLog('Updating recovery date');
  });

  it('logs a failed privacy save', async () => {
    const root = await render();
    await press(root, 'Save Privacy Settings');
    expectOneCleanLog('Updating privacy settings');
  });

  it('logs a failed notification save', async () => {
    resetState({userData: {id: 'user1', displayName: 'Sam'}});
    const root = await render();
    await press(root, 'Save Notification Settings');
    expectOneCleanLog('Updating notification settings');
  });

  it('logs a failed photo upload', async () => {
    mockLaunchImageLibrary.mockResolvedValue({assets: [{uri: 'file:///p'}]});
    mockPutFile.mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Change Photo');
    expectOneCleanLog('Uploading profile photo');
  });

  it('logs a failed photo selection', async () => {
    mockLaunchImageLibrary.mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Change Photo');
    expectOneCleanLog('Selecting profile photo');
  });

  it('logs a failed data export', async () => {
    mockCallable.mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Download My Data');
    await pressAlertButton('Export');
    expectOneCleanLog('Exporting user data');
  });

  it('logs a failed account deletion without the email', async () => {
    mockCallable.mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Delete My Account');
    await pressAlertButton('Continue');
    await typeInto(root, 'Enter your email to confirm', 'sam@test.com');
    await press(root, 'Delete My Account', 1);
    expectOneCleanLog('Deleting account');
  });

  it('logs a legal page that fails to open', async () => {
    (Linking.canOpenURL as jest.Mock).mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Privacy Policy');
    expectOneCleanLog('Opening legal page');
  });

  // The logger downgrades an expected callable code to a warning.
  it('warns, not errors, for a permission-denied deletion', async () => {
    logError.mockRestore();
    logWarn.mockRestore();
    mockCallable.mockRejectedValue(
      Object.assign(new Error('denied'), {
        code: 'functions/permission-denied',
      }),
    );
    const root = await render();
    await press(root, 'Delete My Account');
    await pressAlertButton('Continue');
    await typeInto(root, 'Enter your email to confirm', 'sam@test.com');
    await press(root, 'Delete My Account', 1);
    expect(console.error).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      'Deleting account',
      expect.any(Error),
    );
  });

  it('logs nothing for refusals the user can fix', async () => {
    (Linking.canOpenURL as jest.Mock).mockResolvedValue(false);
    mockAuth.currentUser = {uid: 'user1', email: 'sam@test.com'};
    const root = await render();
    await press(root, 'Terms of Service');
    await press(root, 'Delete My Account');
    await pressAlertButton('Continue');
    await typeInto(root, 'Enter your email to confirm', 'nope@test.com');
    await press(root, 'Delete My Account', 1);
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).not.toHaveBeenCalled();
  });
});
