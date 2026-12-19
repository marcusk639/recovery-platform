import {Alert} from 'react-native';
import {
  act,
  alertButton,
  ChatModel,
  fetchGroupById,
  fetchRecentMessages,
  flush,
  has,
  hasText,
  initializeGroupChat,
  markChatAsRead,
  mockDispatch,
  mockGoBack,
  mockIsGroupAdmin,
  mockListen,
  mockNavigate,
  mockSetOptions,
  mockThunks,
  msg,
  render,
  resetState,
  setStore,
  setUp,
  unmountAll,
} from './groupChatHarness';

// Characterization tests: pin the membership gate, chat initialization,
// header and status display before the screen is split.
setUp();

const conditionError = () => {
  const err = new Error('skipped');
  err.name = 'ConditionError';
  return err;
};

describe('GroupChatScreen — non-member gate', () => {
  it('shows the locked view and no composer to a non-member', async () => {
    resetState({isMember: false});
    const root = await render();
    expect(has(root, 'group-chat-screen-g1')).toBe(true);
    expect(hasText(root, 'Access Restricted')).toBe(true);
    expect(
      hasText(root, 'You must be a member of this group to access the chat.'),
    ).toBe(true);
    expect(has(root, 'chat-message-input')).toBe(false);
    expect(has(root, 'chat-message-list')).toBe(false);
  });

  it('does not alert a visitor who was never a member', async () => {
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    resetState({isMember: false});
    await render();
    act(() => jest.advanceTimersByTime(1000));
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(initializeGroupChat).not.toHaveBeenCalled();
  });

  it('alerts after 500ms and goes back when membership is lost after the check', async () => {
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    const root = await render();
    setStore({isMember: false});
    expect(hasText(root, 'Access Restricted')).toBe(true);
    act(() => jest.advanceTimersByTime(499));
    expect(Alert.alert).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Access Restricted',
      'You must be a member of this group to access the chat.',
      expect.any(Array),
    );
    alertButton(0, 'OK').onPress();
    expect(mockGoBack).toHaveBeenCalled();
  });
});

describe('GroupChatScreen — chat initialization', () => {
  it('loads the group on mount', async () => {
    await render();
    expect(fetchGroupById).toHaveBeenCalledWith('g1');
  });

  it('does not initialize when membership was already known on mount', async () => {
    await render();
    expect(initializeGroupChat).not.toHaveBeenCalled();
    expect(fetchRecentMessages).not.toHaveBeenCalled();
    expect(mockIsGroupAdmin).not.toHaveBeenCalled();
  });

  it('initializes once membership arrives after the group loads', async () => {
    resetState({isMember: false});
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(initializeGroupChat).toHaveBeenCalledWith('g1');
    expect(fetchRecentMessages).toHaveBeenCalledWith('g1');
    expect(mockIsGroupAdmin).toHaveBeenCalledWith('g1', 'user1');
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('initializes only once even if membership flips again', async () => {
    resetState({isMember: false});
    await render();
    setStore({isMember: true});
    await act(flush);
    setStore({isMember: false});
    setStore({isMember: true});
    await act(flush);
    expect(initializeGroupChat).toHaveBeenCalledTimes(1);
  });

  it('still initializes when the group fetch was skipped as cached', async () => {
    resetState({isMember: false});
    mockThunks['groups/fetchById'] = () => Promise.reject(conditionError());
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(initializeGroupChat).toHaveBeenCalledWith('g1');
  });

  it('never initializes when the group fetch fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState({isMember: false});
    mockThunks['groups/fetchById'] = () => Promise.reject(new Error('down'));
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(initializeGroupChat).not.toHaveBeenCalled();
  });

  it('alerts when initialization fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState({isMember: false});
    mockThunks['chat/initialize'] = () => Promise.reject(new Error('boom'));
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to load chat. Please try again.',
    );
    expect(fetchRecentMessages).not.toHaveBeenCalled();
  });

  it('alerts when the admin check fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockIsGroupAdmin.mockRejectedValue(new Error('offline'));
    resetState({isMember: false});
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to load chat. Please try again.',
    );
  });

  it('stays silent when initialization was skipped as cached', async () => {
    resetState({isMember: false});
    mockThunks['chat/initialize'] = () => Promise.reject(conditionError());
    await render();
    setStore({isMember: true});
    await act(flush);
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});

describe('GroupChatScreen — focus, header and status', () => {
  it('marks the chat read when focused', async () => {
    await render();
    expect(markChatAsRead).toHaveBeenCalledWith({groupId: 'g1'});
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({type: 'chat/markChatRead'}),
    );
  });

  it('titles the screen and opens chat info from the header button', async () => {
    await render();
    const options = mockSetOptions.mock.calls[0][0];
    expect(options.title).toBe('Test Group');
    const button = options.headerRight();
    button.props.onPress();
    expect(mockNavigate).toHaveBeenCalledWith('GroupChatInfo', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
  });

  it('shows the loader while the first page loads', async () => {
    resetState({status: 'loading'});
    const root = await render();
    expect(has(root, 'chat-loader')).toBe(true);
    expect(hasText(root, 'Loading messages...')).toBe(true);
    expect(has(root, 'chat-message-list')).toBe(false);
    expect(ChatModel.listenForMessages).not.toHaveBeenCalled();
  });

  it('keeps the list while loading if messages are already shown', async () => {
    resetState({status: 'loading', messages: [msg('m1')]});
    const root = await render();
    expect(has(root, 'chat-loader')).toBe(false);
    expect(has(root, 'chat-message-m1')).toBe(true);
  });

  it('shows the empty state when there are no messages', async () => {
    const root = await render();
    expect(hasText(root, 'No messages yet')).toBe(true);
    expect(hasText(root, 'Start the conversation!')).toBe(true);
  });

  it('shows the store error in a banner', async () => {
    resetState({error: 'Something broke'});
    const root = await render();
    expect(has(root, 'chat-error-banner')).toBe(true);
    expect(hasText(root, 'Something broke')).toBe(true);
  });

  it('shows no error banner without an error', async () => {
    const root = await render();
    expect(has(root, 'chat-error-banner')).toBe(false);
  });

  it('stops listening for messages on unmount', async () => {
    await render();
    expect(ChatModel.listenForMessages).toHaveBeenCalledWith(
      'g1',
      expect.any(Function),
    );
    expect(mockListen.unsubscribe).not.toHaveBeenCalled();
    unmountAll();
    expect(mockListen.unsubscribe).toHaveBeenCalled();
  });
});
