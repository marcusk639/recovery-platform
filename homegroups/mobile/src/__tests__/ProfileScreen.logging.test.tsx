import {
  failWith,
  fullUserData,
  flipSwitch,
  logger,
  mockAuth,
  mockDispatch,
  mockLaunchImageLibrary,
  press,
  render,
  resetState,
  setUp,
  toggleEdit,
  typeInto,
} from './profileScreenHarness';

// Pins the split screen's logging: failures go through utils/logger with a
// fixed context and never carry the user's details. The pre-split screen
// logged with console.error, so this suite describes the new code only.
setUp();

type Root = Awaited<ReturnType<typeof render>>;

// Every name, email, phone and date the fixture or the drafts put on screen.
const PII = [
  'Sam',
  'sam@test.com',
  '5551234567',
  '(555) 123-4567',
  '2020-03-15',
  'March 15, 2020',
  'Alex Bee',
  '5559876543',
];
const failure = Object.assign(new Error('permission-denied'), {
  code: 'permission-denied',
});

let logError: jest.SpyInstance;
beforeEach(() => {
  logError = jest.spyOn(logger, 'error').mockImplementation(() => {});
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
  const logged = dump(logError.mock.calls[0]);
  for (const value of PII) {
    expect(logged).not.toContain(value);
  }
}

const saveDraft = async (
  root: Root,
  title: string,
  input: string,
  v: string,
) => {
  await toggleEdit(root, title);
  await typeInto(root, input, v);
  await press(root, 'Save');
};

describe('ProfileScreen — failure logging', () => {
  it('logs a failed display name save without the name', async () => {
    mockDispatch.mockReturnValue(failWith(failure));
    const root = await render();
    await saveDraft(root, 'Display Name', 'Your name', 'Alex Bee');
    expectOneCleanLog('Updating display name');
  });

  it('logs a failed phone save without the number', async () => {
    mockDispatch.mockReturnValue(failWith(failure));
    const root = await render();
    await saveDraft(root, 'Phone Number', 'Your phone number', '5559876543');
    expectOneCleanLog('Updating phone number');
  });

  it('logs a failed privacy update', async () => {
    mockDispatch.mockReturnValue(failWith(failure));
    const root = await render();
    await flipSwitch(root, 'Show Phone Number', true);
    expectOneCleanLog('Updating privacy settings');
  });

  it('logs a failed photo upload', async () => {
    mockLaunchImageLibrary.mockResolvedValue({
      assets: [{uri: 'file:///p.jpg'}],
    });
    const root = await render();
    mockAuth.currentUser = null;
    await press(root, 'Change Photo');
    expectOneCleanLog('Uploading profile photo');
  });

  it('logs a failed photo selection', async () => {
    mockLaunchImageLibrary.mockRejectedValue(failure);
    const root = await render();
    await press(root, 'Change Photo');
    expectOneCleanLog('Selecting profile photo');
  });
});
