/**
 * DirectMessageScreen: sending (optimistic message, failure rollback),
 * replying and the attach button.
 */
import {
  ME,
  NOW,
  PEER,
  PEER_NAME,
  ROUTE_THREAD,
  THREAD,
  addOptimisticMessage,
  mockLogger,
  mockNavigate,
  mockRouteParams,
  mockThunks,
  msg,
  removeOptimisticMessage,
  render,
  sendMessage,
  setCurrentUser,
  setMessagesInStore,
  setUp,
  signIn,
} from '../../../__tests__/directMessageHarness';
import {
  alertCalls,
  byTestID,
  has,
  hasText,
  list,
  longPress,
  press,
  pressAsync,
  send,
  type,
} from '../../../__tests__/directMessageQueries';

setUp();

const input = (root: Awaited<ReturnType<typeof render>>) =>
  byTestID(root, 'dm-message-input')[0].props.value;
const optimistic = () =>
  (addOptimisticMessage as unknown as jest.Mock).mock.calls[0][0];

describe('guards', () => {
  it.each(['', '   ', '\n\t'])(
    'sends nothing for blank text %j',
    async text => {
      const root = await render();
      type(root, text);
      await send(root);

      expect(addOptimisticMessage).not.toHaveBeenCalled();
      expect(sendMessage).not.toHaveBeenCalled();
      expect(alertCalls()).toEqual([]);
    },
  );

  it('alerts when signed out by the time of sending', async () => {
    const root = await render();
    setCurrentUser(null);
    type(root, 'hello');
    await send(root);

    expect(alertCalls()).toEqual([
      ['Error', 'You must be logged in to send messages'],
    ]);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('alerts when there is no thread id yet', async () => {
    mockThunks['dm/initializeThread'] = () => new Promise(() => {});
    mockRouteParams.threadId = '';
    const root = await render();
    type(root, 'hello');
    await send(root);

    expect(alertCalls()).toEqual([['Error', 'Thread not initialized']]);
    expect(addOptimisticMessage).not.toHaveBeenCalled();
  });

  it('sends on the route thread while initialization is still pending', async () => {
    mockThunks['dm/initializeThread'] = () => new Promise(() => {});
    const root = await render();
    type(root, 'hello');
    await send(root);

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({threadId: ROUTE_THREAD}),
    );
  });
});

describe('optimistic send', () => {
  it('adds an optimistic message built from the signed-in user', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    signIn({displayName: 'Test Me', photoURL: 'https://example.test/p.png'});
    const root = await render();
    type(root, '  hello there  ');
    await send(root);

    expect(addOptimisticMessage).toHaveBeenCalledTimes(1);
    const {threadId, message} = optimistic();
    expect(threadId).toBe(THREAD);
    expect(message.id).toMatch(new RegExp(`^temp_${NOW}_[a-z0-9]{1,9}$`));
    expect(message).toEqual({
      id: message.id,
      threadId: THREAD,
      senderId: ME,
      senderName: 'Test Me',
      senderPhotoURL: 'https://example.test/p.png',
      text: 'hello there',
      sentAt: NOW,
      read: {[ME]: true},
      attachments: [],
      reactions: {},
      replyTo: null,
      isOptimistic: true,
    });
  });

  it('names the sender Anonymous with no photo when the profile has neither', async () => {
    signIn({displayName: null, photoURL: null});
    const root = await render();
    type(root, 'hi');
    await send(root);

    expect(optimistic().message.senderName).toBe('Anonymous');
    expect(optimistic().message.senderPhotoURL).toBeUndefined();
  });

  it('sends the trimmed text with no reply', async () => {
    const root = await render();
    type(root, '  hello  ');
    await send(root);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      threadId: THREAD,
      text: 'hello',
      replyToMessageId: null,
    });
  });

  it('clears the input before the send resolves', async () => {
    mockThunks['dm/send'] = () => new Promise(() => {});
    const root = await render();
    type(root, 'hello');
    await send(root);

    expect(input(root)).toBe('');
  });

  it('keeps the optimistic message when the send succeeds', async () => {
    const root = await render();
    type(root, 'hello');
    await send(root);

    expect(removeOptimisticMessage).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
  });

  it('scrolls to the end 100ms after adding the optimistic message', async () => {
    const root = await render();
    const scrollToEnd = jest
      .spyOn(list(root).instance, 'scrollToEnd')
      .mockImplementation(() => {});
    const timeout = jest.spyOn(global, 'setTimeout');
    type(root, 'hello');
    await send(root);

    const call = timeout.mock.calls.find(([, ms]) => ms === 100);
    expect(call).toBeDefined();
    expect(scrollToEnd).not.toHaveBeenCalled();
    (call![0] as () => void)();
    expect(scrollToEnd).toHaveBeenCalledWith({animated: true});
  });
});

describe('send failure', () => {
  it('removes the same optimistic message, logs and alerts', async () => {
    mockThunks['dm/send'] = () => Promise.reject(new Error('send failed'));
    const root = await render();
    type(root, 'hello');
    await send(root);

    const tempId = optimistic().message.id;
    expect(removeOptimisticMessage).toHaveBeenCalledWith({
      threadId: THREAD,
      messageId: tempId,
    });
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error sending message',
      expect.any(Error),
    );
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to send message. Please try again.'],
    ]);
  });

  it('does not restore the typed text after a failure', async () => {
    mockThunks['dm/send'] = () => Promise.reject(new Error('send failed'));
    const root = await render();
    type(root, 'hello');
    await send(root);

    expect(input(root)).toBe('');
  });
});

describe('replying', () => {
  it('shows the reply banner, then sends the reply and clears it', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);
    longPress(root, 'm1');
    press(root, 'chat-message-option-reply');

    expect(has(root, 'chat-replying-to-banner')).toBe(true);
    expect(hasText(root, `Replying to ${PEER_NAME}`)).toBe(true);
    expect(has(root, 'chat-reaction-option-heart')).toBe(false);

    type(root, 'my reply');
    await send(root);

    expect(optimistic().message.replyTo).toEqual({
      messageId: 'm1',
      senderName: PEER_NAME,
      text: 'fixture text m1',
    });
    expect(sendMessage).toHaveBeenCalledWith({
      threadId: THREAD,
      text: 'my reply',
      replyToMessageId: 'm1',
    });
    expect(has(root, 'chat-replying-to-banner')).toBe(false);
  });

  it('quotes empty text when replying to a message without text', async () => {
    const root = await render();
    setMessagesInStore([msg('img', {text: undefined})]);
    longPress(root, 'img');
    press(root, 'chat-message-option-reply');
    type(root, 'nice');
    await send(root);

    expect(optimistic().message.replyTo.text).toBe('');
  });

  it('cancels the reply from the banner', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);
    longPress(root, 'm1');
    press(root, 'chat-message-option-reply');
    press(root, 'chat-cancel-reply-button');

    expect(has(root, 'chat-replying-to-banner')).toBe(false);
    type(root, 'plain');
    await send(root);
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({replyToMessageId: null}),
    );
  });

  it('clears the reply even when the send fails', async () => {
    mockThunks['dm/send'] = () => Promise.reject(new Error('send failed'));
    const root = await render();
    setMessagesInStore([msg('m1')]);
    longPress(root, 'm1');
    press(root, 'chat-message-option-reply');
    type(root, 'reply');
    await send(root);

    expect(has(root, 'chat-replying-to-banner')).toBe(false);
  });
});

describe('attach', () => {
  it('opens the media picker for this DM thread', async () => {
    const root = await render();
    await pressAsync(root, 'chat-attach-button');

    expect(mockNavigate).toHaveBeenCalledWith('ChatMediaPicker', {
      context: 'dm',
      threadId: THREAD,
      otherUserId: PEER,
      otherUserName: PEER_NAME,
    });
  });

  it('shows the placeholder and the attach button', async () => {
    const root = await render();

    expect(byTestID(root, 'dm-message-input')[0].props.placeholder).toBe(
      'Type a message...',
    );
    expect(has(root, 'chat-attach-button')).toBe(true);
  });
});
