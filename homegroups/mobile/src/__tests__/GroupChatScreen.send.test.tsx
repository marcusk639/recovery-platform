import {Alert, Animated} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  addOptimisticMessage,
  byTestID,
  has,
  hasText,
  longPress,
  act,
  mockAuth,
  mockNavigate,
  mockThunks,
  msg,
  press,
  pressAsync,
  removeOptimisticMessage,
  render,
  resetState,
  sendMessage,
  setUp,
  type,
} from './groupChatHarness';

// Characterization tests: pin the composer, sending, mentions and replies
// before the screen is split.
setUp();

const sendButton = (root: ReactTestInstance) =>
  byTestID(root, 'chat-send-button')[0];
const inputValue = (root: ReactTestInstance) =>
  byTestID(root, 'chat-message-input')[0].props.value;
const sentArg = () => (sendMessage as unknown as jest.Mock).mock.calls[0][0];
const optimistic = () =>
  (addOptimisticMessage as unknown as jest.Mock).mock.calls[0][0];

describe('GroupChatScreen — composer', () => {
  const input = (root: ReactTestInstance) =>
    byTestID(root, 'chat-message-input')[0];
  // Input height animations only (buttons animate their own opacity natively).
  const heights = () =>
    (Animated.timing as jest.Mock).mock.calls
      .filter(c => c[1].useNativeDriver === false)
      .map(c => c[1].toValue);

  it('opens the media picker from the attach button', async () => {
    const root = await render();
    press(root, 'chat-attach-button');
    expect(mockNavigate).toHaveBeenCalledWith('ChatMediaPicker', {
      context: 'group',
      groupId: 'g1',
    });
  });

  it('grows the input on focus and shrinks it on blur only when empty', async () => {
    const root = await render();
    jest.spyOn(Animated, 'timing');
    act(() => input(root).props.onFocus());
    expect(heights()).toEqual([60]);
    type(root, 'draft');
    act(() => input(root).props.onBlur());
    expect(heights()).toEqual([60]);
    type(root, '');
    act(() => input(root).props.onBlur());
    expect(heights()).toEqual([60, 50]);
  });
});

describe('GroupChatScreen — send button', () => {
  it('is disabled and grey while the input is empty or blank', async () => {
    const root = await render();
    expect(sendButton(root).props.disabled).toBe(true);
    expect(sendButton(root).findByType('Icon' as any).props.color).toBe(
      '#BDBDBD',
    );
    type(root, '   ');
    expect(sendButton(root).props.disabled).toBe(true);
  });

  it('is enabled and blue once there is text', async () => {
    const root = await render();
    type(root, 'hello');
    expect(sendButton(root).props.disabled).toBe(false);
    expect(sendButton(root).findByType('Icon' as any).props.color).toBe(
      '#2196F3',
    );
  });
});

describe('GroupChatScreen — sending', () => {
  it('adds an optimistic message, sends the trimmed text and clears the input', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1234);
    mockAuth.currentUser = {uid: 'user1', displayName: 'Me', photoURL: 'p.png'};
    const root = await render();
    type(root, '  hello there  ');
    await pressAsync(root, 'chat-send-button');

    expect(optimistic()).toEqual({
      groupId: 'g1',
      message: {
        id: expect.stringMatching(/^temp_1234_[a-z0-9]+$/),
        groupId: 'g1',
        senderId: 'user1',
        senderName: 'Me',
        senderPhotoURL: 'p.png',
        text: 'hello there',
        sentAt: 1234,
        readBy: {user1: true},
        attachments: [],
        reactions: {},
        replyTo: undefined,
        isSystemMessage: false,
        mentionedUserIds: [],
        isOptimistic: true,
      },
    });
    expect(sentArg()).toEqual({
      groupId: 'g1',
      text: 'hello there',
      replyToMessageId: null,
      mentionedUserIds: [],
    });
    expect(inputValue(root)).toBe('');
    expect(removeOptimisticMessage).not.toHaveBeenCalled();
  });

  it('names an anonymous sender "Anonymous"', async () => {
    mockAuth.currentUser = {uid: 'user1', displayName: null};
    const root = await render();
    type(root, 'hi');
    await pressAsync(root, 'chat-send-button');
    expect(optimistic().message.senderName).toBe('Anonymous');
    expect(optimistic().message.senderPhotoURL).toBeUndefined();
  });

  it('does nothing for whitespace-only text', async () => {
    const root = await render();
    type(root, '   ');
    await pressAsync(root, 'chat-send-button');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(addOptimisticMessage).not.toHaveBeenCalled();
  });

  it('asks a signed-out user to log in', async () => {
    const root = await render();
    mockAuth.currentUser = null;
    type(root, 'hi');
    await pressAsync(root, 'chat-send-button');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'You must be logged in to send messages',
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('removes the optimistic message and alerts when sending fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockThunks['chat/send'] = () => Promise.reject(new Error('offline'));
    const root = await render();
    type(root, 'hi');
    await pressAsync(root, 'chat-send-button');
    expect(removeOptimisticMessage).toHaveBeenCalledWith({
      groupId: 'g1',
      messageId: optimistic().message.id,
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to send message. Please try again.',
    );
    expect(inputValue(root)).toBe('');
  });
});

describe('GroupChatScreen — mentions', () => {
  const members = [
    {id: 'a1', name: 'Alice'},
    {id: 'b1', name: 'Bob Smith'},
  ];

  async function sendText(text: string) {
    resetState({members});
    const root = await render();
    type(root, text);
    await pressAsync(root, 'chat-send-button');
    return sentArg().mentionedUserIds;
  }

  it('resolves a trailing mention by name, ignoring case', async () => {
    expect(await sendText('thanks @alice')).toEqual(['a1']);
  });

  it('resolves a multi-word name at the end of the message', async () => {
    expect(await sendText('hey @Bob Smith')).toEqual(['b1']);
  });

  it('does not resolve a mention followed by more words', async () => {
    expect(await sendText('@Alice see you tonight')).toEqual([]);
  });

  it('passes the same ids to the optimistic message', async () => {
    await sendText('hi @Alice');
    expect(optimistic().message.mentionedUserIds).toEqual(['a1']);
  });
});

describe('GroupChatScreen — replying', () => {
  async function startReply() {
    resetState({messages: [msg('m1', {text: 'original'})]});
    const root = await render();
    longPress(root, 'm1');
    press(root, 'chat-message-option-reply');
    return root;
  }

  it('shows a reply banner and closes the picker', async () => {
    const root = await startReply();
    expect(has(root, 'chat-replying-to-banner')).toBe(true);
    expect(hasText(root, 'Replying to Alice')).toBe(true);
    expect(hasText(root, 'original')).toBe(true);
    expect(has(root, 'chat-reaction-picker-m1')).toBe(false);
  });

  it('sends the reply and clears the banner', async () => {
    const root = await startReply();
    type(root, 'agreed');
    await pressAsync(root, 'chat-send-button');
    expect(sentArg().replyToMessageId).toBe('m1');
    expect(optimistic().message.replyTo).toEqual({
      messageId: 'm1',
      senderName: 'Alice',
      text: 'original',
    });
    expect(has(root, 'chat-replying-to-banner')).toBe(false);
  });

  it('cancels the reply from the banner', async () => {
    const root = await startReply();
    press(root, 'chat-cancel-reply-button');
    expect(has(root, 'chat-replying-to-banner')).toBe(false);
    type(root, 'never mind');
    await pressAsync(root, 'chat-send-button');
    expect(sentArg().replyToMessageId).toBeNull();
  });
});
