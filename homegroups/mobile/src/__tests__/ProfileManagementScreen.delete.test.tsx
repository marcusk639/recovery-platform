import {ActivityIndicator, Modal, StyleSheet} from 'react-native';
import {
  act,
  alertCalls,
  flush,
  hasText,
  inputProps,
  isDisabled,
  layoutHash,
  mockAuth,
  mockCallable,
  mockHttpsCallable,
  mockSignOut,
  press,
  pressAlertButton,
  pressableFor,
  render,
  setUp,
  texts,
  typeInto,
} from './profileManagementHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;
const EMAIL_INPUT = 'Enter your email to confirm';
const DELETE = 'Delete My Account';
// While the modal is open the row and the modal button share the label.
const MODAL_DELETE = 1;

const MODAL_TEXTS = [
  'Delete Account',
  'This action is permanent and cannot be undone. All your data will be deleted, including:',
  '• Your profile and settings',
  '• All group memberships',
  '• Direct messages',
  '• Sponsorship relationships',
  'To confirm, please enter your email address:',
  'Sam@Test.com',
  'Cancel',
  'Delete My Account',
];

async function openModal(): Promise<Root> {
  const root = await render();
  await press(root, DELETE);
  await pressAlertButton('Continue');
  return root;
}

const modalVisible = (root: Root) => root.findByType(Modal).props.visible;
const confirmDelete = (root: Root, email: string) =>
  typeInto(root, EMAIL_INPUT, email).then(() =>
    press(root, DELETE, MODAL_DELETE),
  );

describe('ProfileManagementScreen — account deletion', () => {
  it('asks before opening the confirmation modal', async () => {
    const root = await render();
    expect(modalVisible(root)).toBe(false);
    await press(root, DELETE);
    const [title, message, buttons] = alertCalls()[0];
    expect(title).toBe('Delete Account');
    expect(message).toBe(
      'Are you sure you want to delete your account? This action cannot be undone and all your data will be permanently deleted.',
    );
    expect(buttons.map((b: any) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Continue', 'destructive'],
    ]);
    expect(modalVisible(root)).toBe(false);
  });

  it('shows the modal with the account email and a disabled button', async () => {
    const root = await openModal();
    const modal = root.findByType(Modal);
    expect(modal.props.visible).toBe(true);
    expect(modal.props.animationType).toBe('slide');
    expect(modal.props.transparent).toBe(true);
    expect(texts(modal)).toEqual(MODAL_TEXTS);
    expect(inputProps(root, EMAIL_INPUT)).toMatchObject({
      value: '',
      keyboardType: 'email-address',
      autoCapitalize: 'none',
      autoCorrect: false,
      editable: true,
    });
    expect(isDisabled(root, DELETE, MODAL_DELETE)).toBe(true);
    const style = StyleSheet.flatten(
      pressableFor(root, DELETE, MODAL_DELETE).props.style,
    );
    expect(style.backgroundColor).toBe('#FFCDD2');
    expect(layoutHash(root)).toBe('c34c72ef12da525c01c847aa548c8ac680307d45');
  });

  it('refuses an email that does not match', async () => {
    const root = await openModal();
    await confirmDelete(root, 'other@test.com');
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(alertCalls()[1]).toEqual([
      'Email Mismatch',
      'The email you entered does not match your account email. Please try again.',
    ]);
    expect(modalVisible(root)).toBe(true);
  });

  // Bug kept: the comparison ignores case but not surrounding spaces.
  it('refuses a matching email with a trailing space', async () => {
    const root = await openModal();
    await confirmDelete(root, 'sam@test.com ');
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(alertCalls()[1][0]).toBe('Email Mismatch');
  });

  it('refuses when the account has no email', async () => {
    const root = await openModal();
    mockAuth.currentUser = {uid: 'user1', email: null};
    await confirmDelete(root, 'sam@test.com');
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(alertCalls()[1]).toEqual([
      'Error',
      'Unable to verify your account. Please sign in again.',
    ]);
  });

  it('deletes with the typed email, closes, then signs out on OK', async () => {
    const root = await openModal();
    await confirmDelete(root, 'SAM@test.com');
    expect(mockHttpsCallable).toHaveBeenCalledWith('deleteUserAccount');
    expect(mockCallable).toHaveBeenCalledWith({confirmEmail: 'SAM@test.com'});
    expect(modalVisible(root)).toBe(false);
    const [title, message, buttons] = alertCalls()[1];
    expect([title, message]).toEqual([
      'Account Deleted',
      'Your account and data have been successfully deleted.',
    ]);
    expect(buttons.map((b: any) => b.text)).toEqual(['OK']);
    expect(mockSignOut).not.toHaveBeenCalled();
    await pressAlertButton('OK');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('swallows a sign-out failure after deletion', async () => {
    mockSignOut.mockRejectedValue(new Error('gone'));
    const root = await openModal();
    await confirmDelete(root, 'sam@test.com');
    await pressAlertButton('OK');
    expect(alertCalls()).toHaveLength(2);
  });

  it('clears the typed email after a deletion', async () => {
    const root = await openModal();
    await confirmDelete(root, 'sam@test.com');
    await press(root, DELETE);
    await pressAlertButton('Continue');
    expect(inputProps(root, EMAIL_INPUT).value).toBe('');
  });

  it('alerts the failure message or the fallback and stays open', async () => {
    mockCallable.mockRejectedValueOnce(new Error('permission-denied'));
    mockCallable.mockRejectedValueOnce({});
    const root = await openModal();
    await confirmDelete(root, 'sam@test.com');
    await press(root, DELETE, MODAL_DELETE);
    expect(alertCalls().slice(1)).toEqual([
      ['Error', 'permission-denied'],
      ['Error', 'Failed to delete account. Please try again.'],
    ]);
    expect(modalVisible(root)).toBe(true);
    expect(inputProps(root, EMAIL_INPUT).value).toBe('sam@test.com');
    expect(isDisabled(root, DELETE, MODAL_DELETE)).toBe(false);
  });

  it('locks the modal while the deletion runs', async () => {
    let finish!: () => void;
    mockCallable.mockReturnValue(new Promise<void>(r => (finish = r)));
    const root = await openModal();
    await confirmDelete(root, 'sam@test.com');
    const modal = root.findByType(Modal);
    expect(modal.findAllByType(ActivityIndicator)).toHaveLength(1);
    expect(hasText(modal, DELETE)).toBe(false);
    expect(inputProps(root, EMAIL_INPUT).editable).toBe(false);
    expect(isDisabled(root, 'Cancel')).toBe(true);
    await act(async () => modal.props.onRequestClose());
    expect(modalVisible(root)).toBe(true);
    await act(async () => {
      finish();
      await flush();
    });
    expect(modalVisible(root)).toBe(false);
  });

  it('closes and clears on Cancel', async () => {
    const root = await openModal();
    await typeInto(root, EMAIL_INPUT, 'sam@');
    await press(root, 'Cancel');
    expect(modalVisible(root)).toBe(false);
    await press(root, DELETE);
    await pressAlertButton('Continue');
    expect(inputProps(root, EMAIL_INPUT).value).toBe('');
  });

  it('closes and clears on the back button', async () => {
    const root = await openModal();
    await typeInto(root, EMAIL_INPUT, 'sam@');
    await act(async () => root.findByType(Modal).props.onRequestClose());
    expect(modalVisible(root)).toBe(false);
    await press(root, DELETE);
    await pressAlertButton('Continue');
    expect(inputProps(root, EMAIL_INPUT).value).toBe('');
  });

  it('does nothing on the first alert Cancel', async () => {
    const root = await render();
    await press(root, DELETE);
    expect(alertCalls()[0][2][0].onPress).toBeUndefined();
    expect(modalVisible(root)).toBe(false);
  });
});
