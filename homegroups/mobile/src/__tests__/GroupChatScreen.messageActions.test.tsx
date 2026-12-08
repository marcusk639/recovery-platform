import {Alert} from 'react-native';
import {showMessage} from 'react-native-flash-message';
import {
  act,
  addReaction,
  alertButton,
  byTestID,
  deleteMessage,
  flush,
  has,
  longPress,
  mockChildProps,
  mockThunks,
  msg,
  press,
  pressAsync,
  render,
  resetState,
  setUp,
} from './groupChatHarness';

// Characterization tests: pin the long-press picker (reactions, reply, report,
// delete) before the screen is split.
setUp();

const MESSAGES = [
  msg('m1', {senderId: 'other', senderName: 'Alice', text: 'hello'}),
  msg('mine', {senderId: 'user1', senderName: 'Me', text: 'my words'}),
  msg('sys', {senderId: 'system', senderName: 'System', text: 'joined'}),
];

async function openPicker(id: string) {
  resetState({messages: MESSAGES});
  const root = await render();
  longPress(root, id);
  return root;
}

describe('GroupChatScreen — reaction picker', () => {
  it('opens on long-press with every reaction and option', async () => {
    const root = await openPicker('m1');
    expect(has(root, 'chat-reaction-picker-m1')).toBe(true);
    for (const name of ['thumbsup', 'heart', 'laugh', 'wow', 'sad', 'angry']) {
      expect(has(root, `chat-reaction-option-${name}`)).toBe(true);
    }
    expect(has(root, 'chat-message-option-reply')).toBe(true);
    expect(has(root, 'chat-message-option-report')).toBe(true);
    expect(has(root, 'chat-message-option-delete')).toBe(true);
  });

  it('highlights the selected bubble', async () => {
    const root = await openPicker('m1');
    const styles = byTestID(root, 'chat-message-m1')[0]
      .findAll(n => n.type === 'View')
      .map(n => [n.props.style].flat(Infinity));
    expect(
      styles.some(s => s.some(x => x?.backgroundColor === '#E8F5E9')),
    ).toBe(true);
  });

  it('does not open for a system message', async () => {
    const root = await openPicker('sys');
    expect(has(root, 'chat-reaction-picker-sys')).toBe(false);
  });

  it('closes from the backdrop', async () => {
    const root = await openPicker('m1');
    press(root, 'chat-reaction-picker-backdrop');
    expect(has(root, 'chat-reaction-picker-m1')).toBe(false);
  });

  it('adds the chosen reaction and closes', async () => {
    const root = await openPicker('m1');
    await pressAsync(root, 'chat-reaction-option-heart');
    expect(addReaction).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: 'm1',
      reactionType: 'heart',
    });
    expect(has(root, 'chat-reaction-picker-m1')).toBe(false);
  });

  it('alerts and stays open when the reaction fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const root = await openPicker('m1');
    mockThunks['chat/addReaction'] = () => Promise.reject(new Error('no'));
    await pressAsync(root, 'chat-reaction-option-heart');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to add reaction. Please try again.',
    );
    expect(has(root, 'chat-reaction-picker-m1')).toBe(true);
  });
});

describe('GroupChatScreen — delete', () => {
  async function confirmDelete(id: string) {
    const root = await openPicker(id);
    press(root, 'chat-message-option-delete');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Delete Message',
      'Are you sure you want to delete this message?',
      expect.any(Array),
    );
    await act(async () => {
      alertButton(0, 'Delete').onPress();
      await flush();
    });
    return root;
  }

  it('deletes your own message after confirmation', async () => {
    const root = await confirmDelete('mine');
    expect(deleteMessage).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: 'mine',
    });
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Message deleted',
      type: 'info',
      duration: 3000,
    });
    expect(has(root, 'chat-reaction-picker-mine')).toBe(false);
  });

  it("offers delete on another member's message too (admin path)", async () => {
    await confirmDelete('m1');
    expect(deleteMessage).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: 'm1',
    });
  });

  it('closes the picker without deleting on Cancel', async () => {
    const root = await openPicker('m1');
    press(root, 'chat-message-option-delete');
    expect(alertButton(0, 'Cancel').style).toBe('cancel');
    expect(alertButton(0, 'Delete').style).toBe('destructive');
    act(() => alertButton(0, 'Cancel').onPress());
    expect(deleteMessage).not.toHaveBeenCalled();
    expect(has(root, 'chat-reaction-picker-m1')).toBe(false);
  });

  it('alerts when the delete fails and keeps the picker open', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState({messages: MESSAGES});
    mockThunks['chat/delete'] = () => Promise.reject(new Error('denied'));
    const root = await render();
    longPress(root, 'm1');
    press(root, 'chat-message-option-delete');
    await act(async () => {
      alertButton(0, 'Delete').onPress();
      await flush();
    });
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'Error',
      'Failed to delete message. Please try again.',
    );
    expect(showMessage).not.toHaveBeenCalled();
    expect(has(root, 'chat-reaction-picker-m1')).toBe(true);
  });
});

describe('GroupChatScreen — report', () => {
  it("opens the report modal for another member's message", async () => {
    const root = await openPicker('m1');
    expect(mockChildProps.ReportContentModal.visible).toBe(false);
    press(root, 'chat-message-option-report');
    expect(has(root, 'chat-reaction-picker-m1')).toBe(false);
    expect(mockChildProps.ReportContentModal).toMatchObject({
      visible: true,
      contentType: 'message',
      contentId: 'm1',
      contentSnapshot: 'hello',
      reportedUserId: 'other',
      reportedUserName: 'Alice',
      groupId: 'g1',
    });
  });

  it('resets the modal when it closes', async () => {
    const root = await openPicker('m1');
    press(root, 'chat-message-option-report');
    act(() => mockChildProps.ReportContentModal.onClose());
    expect(mockChildProps.ReportContentModal).toMatchObject({
      visible: false,
      contentId: undefined,
      contentSnapshot: undefined,
      reportedUserId: '',
      reportedUserName: '',
    });
  });

  it('refuses to report your own message', async () => {
    const root = await openPicker('mine');
    press(root, 'chat-message-option-report');
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Cannot report',
      description: 'You cannot report your own messages',
      type: 'warning',
    });
    expect(mockChildProps.ReportContentModal.visible).toBe(false);
    expect(has(root, 'chat-reaction-picker-mine')).toBe(false);
  });
});
