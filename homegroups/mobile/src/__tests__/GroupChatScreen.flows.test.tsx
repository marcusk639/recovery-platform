import {Alert} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  byTestID,
  fetchEarlierMessages,
  flush,
  hasText,
  markMessageAsRead,
  mockCheckCanMessage,
  mockDispatch,
  mockListen,
  mockNavigate,
  mockThunks,
  msg,
  render,
  resetState,
  setMessages,
  setStore,
  setUp,
} from './groupChatHarness';

// Characterization tests: pin direct messages from a bubble, loading earlier
// messages and the live listener's read receipts before the screen is split.
setUp();

async function pressAsyncNode(node: ReactTestInstance) {
  let current: ReactTestInstance | null = node;
  while (current && !current.props.onPress) {
    current = current.parent;
  }
  await act(async () => {
    current!.props.onPress();
    await flush();
  });
}

const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && n.props.children === text)[0];

describe('GroupChatScreen — direct message from a bubble', () => {
  async function renderFromAlice() {
    resetState({
      members: [{id: 'other', name: 'Alice', photoUrl: 'alice.png'}],
      messages: [msg('m1', {senderId: 'other', senderName: 'Alice'})],
    });
    return render();
  }

  it('opens the thread from the sender name', async () => {
    const root = await renderFromAlice();
    await pressAsyncNode(textNode(root, 'Alice'));
    expect(mockCheckCanMessage).toHaveBeenCalledWith('user1', 'other');
    expect(mockNavigate).toHaveBeenCalledWith('DirectMessage', {
      threadId: 'thread_user1_other',
      otherUserId: 'other',
      otherUserName: 'Alice',
      otherUserPhotoURL: 'alice.png',
    });
  });

  it('opens the thread from the avatar', async () => {
    const root = await renderFromAlice();
    await pressAsyncNode(textNode(root, 'A'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'DirectMessage',
      expect.objectContaining({otherUserId: 'other'}),
    );
  });

  it('passes no photo when the sender is not a known member', async () => {
    resetState({messages: [msg('m1')]});
    const root = await render();
    await pressAsyncNode(textNode(root, 'Alice'));
    expect(mockNavigate.mock.calls[0][1].otherUserPhotoURL).toBeUndefined();
  });

  it('explains when the member cannot be messaged', async () => {
    mockCheckCanMessage.mockResolvedValue({canMessage: false, reason: 'Nope'});
    const root = await renderFromAlice();
    await pressAsyncNode(textNode(root, 'Alice'));
    expect(Alert.alert).toHaveBeenCalledWith('Cannot Message', 'Nope');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('uses a default reason when none is given', async () => {
    mockCheckCanMessage.mockResolvedValue({canMessage: false});
    const root = await renderFromAlice();
    await pressAsyncNode(textNode(root, 'Alice'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Cannot Message',
      'Unable to message this user',
    );
  });

  it('alerts when the check fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCheckCanMessage.mockRejectedValue(new Error('offline'));
    const root = await renderFromAlice();
    await pressAsyncNode(textNode(root, 'Alice'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to start conversation. Please try again.',
    );
  });
});

describe('GroupChatScreen — loading earlier messages', () => {
  const page = (n: number) =>
    Array.from({length: n}, (_, i) => msg(`m${i}`, {sentAt: i}));
  const list = (root: ReactTestInstance) =>
    byTestID(root, 'chat-message-list')[0];

  it('offers no button below 20 messages', async () => {
    resetState({messages: page(19)});
    const root = await render();
    expect(hasText(root, 'Load earlier messages')).toBe(false);
  });

  it('fetches before the oldest message and shows progress', async () => {
    let finish!: () => void;
    resetState({messages: page(20)});
    mockThunks['chat/fetchEarlier'] = () =>
      new Promise<void>(resolve => (finish = resolve));
    const root = await render();
    await pressAsyncNode(textNode(root, 'Load earlier messages'));
    expect(fetchEarlierMessages).toHaveBeenCalledWith({
      groupId: 'g1',
      beforeMessageId: 'm0',
    });
    expect(hasText(root, 'Loading earlier messages...')).toBe(true);
    expect(hasText(root, 'Load earlier messages')).toBe(false);
    await act(async () => {
      finish();
      await flush();
    });
    expect(hasText(root, 'Loading earlier messages...')).toBe(false);
    expect(hasText(root, 'Load earlier messages')).toBe(true);
  });

  it('loads when a drag starts at the top of the list', async () => {
    resetState({messages: page(20)});
    const root = await render();
    await act(async () => {
      list(root).props.onScrollBeginDrag({
        nativeEvent: {contentOffset: {y: 5}},
      });
      await flush();
    });
    expect(fetchEarlierMessages).not.toHaveBeenCalled();
    await act(async () => {
      list(root).props.onScrollBeginDrag({
        nativeEvent: {contentOffset: {y: 0}},
      });
      await flush();
    });
    expect(fetchEarlierMessages).toHaveBeenCalledTimes(1);
  });

  it('does not load on drag below 20 messages', async () => {
    resetState({messages: page(5)});
    const root = await render();
    await act(async () => {
      list(root).props.onScrollBeginDrag({
        nativeEvent: {contentOffset: {y: 0}},
      });
      await flush();
    });
    expect(fetchEarlierMessages).not.toHaveBeenCalled();
  });

  it('recovers quietly when the fetch fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState({messages: page(20)});
    mockThunks['chat/fetchEarlier'] = () => Promise.reject(new Error('x'));
    const root = await render();
    await pressAsyncNode(textNode(root, 'Load earlier messages'));
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(hasText(root, 'Load earlier messages')).toBe(true);
  });
});

describe('GroupChatScreen — live messages', () => {
  it('stores each update and marks unread messages from others as read', async () => {
    await render();
    const updates = [
      msg('a', {senderId: 'other'}),
      msg('b', {senderId: 'other', readBy: {user1: true}}),
      msg('c', {senderId: 'user1'}),
      msg('d', {senderId: 'other2', readBy: {someoneElse: true}}),
    ];
    mockDispatch.mockClear();
    act(() => mockListen.callbacks[0](updates));
    expect(setMessages).toHaveBeenCalledWith({
      groupId: 'g1',
      messages: updates,
    });
    expect(markMessageAsRead).toHaveBeenCalledTimes(2);
    expect(markMessageAsRead).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: 'a',
    });
    expect(markMessageAsRead).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: 'd',
    });
  });

  it('resubscribes when the chat status changes', async () => {
    await render();
    setStore({status: 'loading'});
    expect(mockListen.unsubscribe).toHaveBeenCalledTimes(1);
    setStore({status: 'succeeded'});
    expect(mockListen.callbacks).toHaveLength(2);
  });
});
