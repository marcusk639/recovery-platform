import {Alert} from 'react-native';
import {
  act,
  alertCalls,
  failWith,
  flush,
  fullUserData,
  inputValue,
  layoutHash,
  mockDispatch,
  press,
  render,
  resetState,
  setUp,
  texts,
  toggleEdit,
  typeInto,
  updateDisplayName,
  updateUserPhoneNumber,
} from './profileScreenHarness';

// Characterization tests: pin the display name and phone number edit flows
// before the screen is split.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const NAME = 'Your name';
const PHONE = 'Your phone number';
const editLabels = (root: Root) =>
  texts(root).filter(t => t === 'Edit' || t === 'Cancel');
const pending = () => {
  let settle!: (fail?: unknown) => void;
  const promise = new Promise<void>((resolve, reject) => {
    settle = fail => (fail ? reject(fail) : resolve());
  });
  mockDispatch.mockReturnValue({unwrap: () => promise});
  return settle;
};

describe('ProfileScreen — editing sections', () => {
  it('opens one section at a time and flips its toggle to Cancel', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    expect(editLabels(root)).toEqual(['Cancel', 'Edit', 'Edit']);
    expect(inputValue(root, NAME)).toBe('Sam T.');
    await toggleEdit(root, 'Phone Number');
    expect(editLabels(root)).toEqual(['Edit', 'Cancel', 'Edit']);
    expect(inputValue(root, NAME)).toBeUndefined();
    await toggleEdit(root, 'Phone Number');
    expect(editLabels(root)).toEqual(['Edit', 'Edit', 'Edit']);
  });

  it.each([
    ['Display Name', 'b330c98f17a30952af1ef9cbe15570cddccf5d45'],
    ['Phone Number', '9b5385296696a6768001699e84addf571c9408ed'],
    ['Sobriety Date', '0ee59c98b30a1cd4481fa14493a00c6a0f4a3f8f'],
  ])('keeps the %s edit layout', async (title, hash) => {
    resetState({userData: fullUserData()});
    const root = await render();
    await toggleEdit(root, title);
    expect(layoutHash(root)).toBe(hash);
  });
});

describe('ProfileScreen — display name', () => {
  it('shows the anonymity hint while editing', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    expect(texts(root)).toContain(
      'For anonymity, we recommend using only your first name and last initial.',
    );
  });

  it('rejects a blank name without dispatching', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, '   ');
    await press(root, 'Save');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Display name cannot be empty',
    );
    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(inputValue(root, NAME)).toBe('   ');
  });

  it('saves the trimmed name and closes the editor', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, '  Alex B.  ');
    await press(root, 'Save');
    expect(updateDisplayName).toHaveBeenCalledWith({displayName: 'Alex B.'});
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/updateDisplayName',
      payload: {displayName: 'Alex B.'},
    });
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(inputValue(root, NAME)).toBeUndefined();
  });

  it('spins and disables Save while saving', async () => {
    const settle = pending();
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await press(root, 'Save');
    const spinner = root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinner).toHaveLength(1);
    expect(texts(root)).not.toContain('Save');
    let button = spinner[0].parent;
    while (button && button.props.onClick === undefined) {
      button = button.parent;
    }
    expect(button!.props.accessibilityState).toEqual({disabled: true});
    await act(async () => {
      settle();
      await flush();
    });
    expect(inputValue(root, NAME)).toBeUndefined();
  });

  it.each([
    [new Error('Name taken'), 'Name taken'],
    // The thunk rejects with a plain string, which has no .message.
    ['User not logged in', 'Failed to update display name. Please try again.'],
  ])('alerts on failure (%s) and stays open', async (reason, shown) => {
    mockDispatch.mockReturnValue(failWith(reason));
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await press(root, 'Save');
    expect(alertCalls()).toEqual([['Error', shown]]);
    expect(inputValue(root, NAME)).toBe('Sam T.');
    expect(texts(root)).toContain('Save');
  });

  it('keeps a cancelled draft when the editor is reopened', async () => {
    const root = await render();
    await toggleEdit(root, 'Display Name');
    await typeInto(root, NAME, 'Draft');
    await toggleEdit(root, 'Display Name');
    await toggleEdit(root, 'Display Name');
    expect(inputValue(root, NAME)).toBe('Draft');
  });
});

describe('ProfileScreen — phone number', () => {
  it('starts from the stored number, else the auth user number', async () => {
    resetState({
      user: {uid: 'user1', phoneNumber: '+15550001111'},
      userData: {id: 'user1', phoneNumber: '5552223333'},
    });
    let root = await render();
    await toggleEdit(root, 'Phone Number');
    expect(inputValue(root, PHONE)).toBe('5552223333');

    resetState({
      user: {uid: 'user1', phoneNumber: '+15550001111'},
      userData: {id: 'user1', phoneNumber: null},
    });
    root = await render();
    await toggleEdit(root, 'Phone Number');
    expect(inputValue(root, PHONE)).toBe('+15550001111');
  });

  it('uses the phone keypad and shows the sharing hint', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    const input = root.findAll(n => n.props.placeholder === PHONE)[0];
    expect(input.props.keyboardType).toBe('phone-pad');
    expect(texts(root)).toContain(
      'This will be used for calls and text messages if you choose to share it.',
    );
  });

  it('saves the number as typed, without validation, and closes', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await typeInto(root, PHONE, ' 555 ');
    await press(root, 'Save');
    expect(updateUserPhoneNumber).toHaveBeenCalledWith(' 555 ');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/updateUserPhoneNumber',
      payload: ' 555 ',
    });
    expect(inputValue(root, PHONE)).toBeUndefined();
  });

  it('allows saving an empty number', async () => {
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await press(root, 'Save');
    expect(updateUserPhoneNumber).toHaveBeenCalledWith('');
  });

  it('spins while saving', async () => {
    const settle = pending();
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await press(root, 'Save');
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(1);
    await act(async () => {
      settle(new Error('x'));
      await flush();
    });
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
  });

  it.each([
    [new Error('Invalid number'), 'Invalid number'],
    ['User not logged in', 'Failed to update phone number. Please try again.'],
  ])('alerts on failure (%s) and stays open', async (reason, shown) => {
    mockDispatch.mockReturnValue(failWith(reason));
    const root = await render();
    await toggleEdit(root, 'Phone Number');
    await press(root, 'Save');
    expect(alertCalls()).toEqual([['Error', shown]]);
    expect(inputValue(root, PHONE)).toBe('');
  });
});
