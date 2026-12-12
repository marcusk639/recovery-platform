import {
  alertCalls,
  editToggle,
  failWith,
  flipSwitch,
  fullUserData,
  hasText,
  inputProps,
  isDisabled,
  mockAuth,
  mockDispatch,
  press,
  render,
  resetState,
  setUp,
  switchFor,
  texts,
  toggleEdit,
  typeInto,
  updateDisplayName,
  updateUserPhoneNumber,
} from './profileManagementHarness';

setUp();

const NAME_INPUT = 'Your name or nickname';
const PHONE_INPUT = 'Your phone number';
const toggleText = (root: Awaited<ReturnType<typeof render>>, label: string) =>
  editToggle(root, label).findByType('Text' as any).props.children;

describe('ProfileManagementScreen — display name', () => {
  beforeEach(() => resetState({userData: fullUserData()}));

  it('opens an editor prefilled from the store', async () => {
    const root = await render();
    expect(toggleText(root, 'Display Name')).toBe('Edit');
    await toggleEdit(root, 'Display Name');
    expect(toggleText(root, 'Display Name')).toBe('Cancel');
    expect(inputProps(root, NAME_INPUT).value).toBe('Sam Taylor');
    expect(hasText(root, 'Use first initial only')).toBe(true);
    expect(
      hasText(
        root,
        'Only your first name and last initial will be shown to other users (e.g., "John S.")',
      ),
    ).toBe(true);
    expect(hasText(root, 'Save Name')).toBe(true);
    // The stored value is replaced by the editor while it is open.
    expect(hasText(root, 'Sam Taylor')).toBe(false);
  });

  it('trims the name, saves it and closes the editor', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME_INPUT, '  Alex B.  ');
    await press(root, 'Save Name');
    expect(updateDisplayName).toHaveBeenCalledWith({displayName: 'Alex B.'});
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(alertCalls()).toEqual([]);
    expect(toggleText(root, 'Display Name')).toBe('Edit');
  });

  it('disables Save for a blank name, so the empty alert never shows', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME_INPUT, '   ');
    expect(isDisabled(root, 'Save Name')).toBe(true);
    await press(root, 'Save Name');
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
  });

  it('alerts the rejection message and stays open', async () => {
    mockDispatch.mockReturnValue(failWith(new Error('Name taken')));
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await press(root, 'Save Name');
    expect(alertCalls()).toEqual([['Error', 'Name taken']]);
    expect(toggleText(root, 'Display Name')).toBe('Cancel');
  });

  // The slice rejects with a plain string, which has no message.
  it('alerts the fallback for a string rejection', async () => {
    mockDispatch.mockReturnValue(failWith('User not logged in'));
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await press(root, 'Save Name');
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to update display name. Please try again.'],
    ]);
  });

  // Bug kept: Cancel only hides the editor; the draft survives a reopen.
  it('keeps the draft after Cancel', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME_INPUT, 'Draft');
    await toggleEdit(root, 'Display Name');
    expect(hasText(root, 'Sam Taylor')).toBe(true);
    await toggleEdit(root, 'Display Name');
    expect(inputProps(root, NAME_INPUT).value).toBe('Draft');
  });

  // Bug kept: the initial-only switch is local state only; Save ignores it.
  it('ignores the initial-only switch when saving', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    expect(switchFor(root, 'Use first initial only').props.value).toBe(false);
    await flipSwitch(root, 'Use first initial only', true);
    expect(switchFor(root, 'Use first initial only').props.value).toBe(true);
    expect(switchFor(root, 'Use first initial only').props.thumbColor).toBe(
      '#2196F3',
    );
    await press(root, 'Save Name');
    expect(updateDisplayName).toHaveBeenCalledWith({displayName: 'Sam Taylor'});
  });

  it('turns the initial-only switch on for a stored "X." name', async () => {
    resetState({userData: {id: 'user1', displayName: 'S.'}});
    const root = await render();
    await toggleEdit(root, 'Display Name');
    expect(switchFor(root, 'Use first initial only').props.value).toBe(true);
  });

  it('leaves the initial-only switch off for longer names ending in a dot', async () => {
    resetState({userData: {id: 'user1', displayName: 'Sam T.'}});
    const root = await render();
    await toggleEdit(root, 'Display Name');
    expect(switchFor(root, 'Use first initial only').props.value).toBe(false);
  });
});

describe('ProfileManagementScreen — phone number', () => {
  beforeEach(() => resetState({userData: fullUserData()}));

  it('opens a phone-pad editor prefilled from the store', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    expect(toggleText(root, 'Phone Number')).toBe('Cancel');
    const input = inputProps(root, PHONE_INPUT);
    expect(input.value).toBe('5551234567');
    expect(input.keyboardType).toBe('phone-pad');
    expect(
      hasText(
        root,
        'This will be used for calls and text messages if you choose to share it.',
      ),
    ).toBe(true);
  });

  it('saves the raw draft, confirms, and leaves the editor open', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await typeInto(root, PHONE_INPUT, ' 555-987-6543 ');
    await press(root, 'Save Phone Number');
    expect(updateUserPhoneNumber).toHaveBeenCalledWith(' 555-987-6543 ');
    expect(alertCalls()).toEqual([
      ['Success', 'Phone number updated successfully'],
    ]);
    expect(toggleText(root, 'Phone Number')).toBe('Cancel');
  });

  it('saves an empty number without validation', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await typeInto(root, PHONE_INPUT, '');
    expect(isDisabled(root, 'Save Phone Number')).toBe(false);
    await press(root, 'Save Phone Number');
    expect(updateUserPhoneNumber).toHaveBeenCalledWith('');
  });

  it('alerts the rejection message or the fallback', async () => {
    mockDispatch.mockReturnValueOnce(failWith(new Error('Bad number')));
    mockDispatch.mockReturnValueOnce(failWith('no message'));
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await press(root, 'Save Phone Number');
    await press(root, 'Save Phone Number');
    expect(alertCalls()).toEqual([
      ['Error', 'Bad number'],
      ['Error', 'Failed to update phone number. Please try again.'],
    ]);
  });

  // The editor falls back to the auth number; the display does not.
  it('prefills the auth phone number when the document has none', async () => {
    resetState({userData: {id: 'user1', displayName: 'Sam'}});
    mockAuth.currentUser = {uid: 'user1', phoneNumber: '+15550001111'};
    const root = await render();
    expect(texts(root).filter(t => t === 'Not set')).toHaveLength(2);
    await toggleEdit(root, 'Phone Number');
    expect(inputProps(root, PHONE_INPUT).value).toBe('+15550001111');
  });

  it('keeps editors independent of each other', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    expect(toggleText(root, 'Display Name')).toBe('Edit');
    expect(toggleText(root, 'Recovery Date')).toBe('Edit');
    await toggleEdit(root, 'Display Name');
    expect(inputProps(root, NAME_INPUT)).toBeDefined();
    expect(inputProps(root, PHONE_INPUT)).toBeDefined();
  });
});
