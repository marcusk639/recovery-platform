import {
  act,
  mockFieldDelete,
  hasText,
  mockAuth,
  mockDoc,
  NOW,
  pressAsync,
  render,
  setUp,
  texts,
  type,
  unmountAll,
} from './groupChatHarness';

// Characterization tests: pin the typing-indicator writes (throttle, idle
// clear, clear on send and unmount) and the display of other people typing.
setUp();

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

const CLEAR = {'typing.user1': mockFieldDelete};
const at = (millis: number) => ({toMillis: () => millis});

function emitTyping(
  typing: Record<string, unknown> | undefined,
  exists = true,
) {
  act(() =>
    mockDoc.listeners.forEach(l =>
      l({exists: () => exists, data: () => ({typing})}),
    ),
  );
}

describe('GroupChatScreen — typing writes', () => {
  it('writes the typing entry to group_chats/{groupId} with merge', async () => {
    const root = await render();
    type(root, 'h');
    expect(mockDoc.ids).toContain('group_chats/g1');
    expect(mockDoc.set).toHaveBeenCalledTimes(1);
    const [data, options] = mockDoc.set.mock.calls[0] as any[];
    expect(options).toEqual({merge: true});
    expect(data.typing.user1.name).toBe('Me');
    expect(data.typing.user1.at.toMillis()).toBe(NOW);
  });

  it('names a user without a display name "Someone"', async () => {
    mockAuth.currentUser = {uid: 'user1', displayName: null};
    const root = await render();
    type(root, 'h');
    const [data] = mockDoc.set.mock.calls[0] as any[];
    expect(data.typing.user1.name).toBe('Someone');
  });

  it('writes at most once per 1.5s', async () => {
    const root = await render();
    type(root, 'h');
    type(root, 'he');
    act(() => jest.advanceTimersByTime(1499));
    type(root, 'hel');
    expect(mockDoc.set).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(1));
    type(root, 'hell');
    expect(mockDoc.set).toHaveBeenCalledTimes(2);
  });

  it('clears the entry after 5s without typing', async () => {
    const root = await render();
    type(root, 'h');
    act(() => jest.advanceTimersByTime(4999));
    expect(mockDoc.update).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(mockDoc.update).toHaveBeenCalledWith(CLEAR);
  });

  it('restarts the 5s idle timer on every keystroke', async () => {
    const root = await render();
    type(root, 'h');
    act(() => jest.advanceTimersByTime(4000));
    type(root, 'he');
    act(() => jest.advanceTimersByTime(4000));
    expect(mockDoc.update).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1000));
    expect(mockDoc.update).toHaveBeenCalledTimes(1);
  });

  it('clears the entry twice on send and cancels the idle timer', async () => {
    const root = await render();
    type(root, 'hello');
    await pressAsync(root, 'chat-send-button');
    expect(mockDoc.update).toHaveBeenCalledTimes(2);
    expect(mockDoc.update).toHaveBeenNthCalledWith(1, CLEAR);
    expect(mockDoc.update).toHaveBeenNthCalledWith(2, CLEAR);
    act(() => jest.advanceTimersByTime(6000));
    expect(mockDoc.update).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes and clears the entry on unmount', async () => {
    await render();
    expect(mockDoc.listeners).toHaveLength(1);
    unmountAll();
    expect(mockDoc.unsubscribe).toHaveBeenCalled();
    expect(mockDoc.update).toHaveBeenCalledWith(CLEAR);
  });

  it('cancels a pending idle clear on unmount', async () => {
    const root = await render();
    type(root, 'h');
    unmountAll();
    expect(mockDoc.update).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(6000));
    expect(mockDoc.update).toHaveBeenCalledTimes(1);
  });

  it('neither subscribes nor writes when signed out', async () => {
    mockAuth.currentUser = null;
    const root = await render();
    type(root, 'h');
    expect(mockDoc.listeners).toHaveLength(0);
    expect(mockDoc.set).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(6000));
    expect(mockDoc.update).not.toHaveBeenCalled();
  });
});

describe('GroupChatScreen — others typing', () => {
  const typingLine = (root: Awaited<ReturnType<typeof render>>) =>
    texts(root).filter(t => t.includes('typing...'));

  it('shows one other person typing', async () => {
    const root = await render();
    emitTyping({
      user1: {name: 'Me', at: at(NOW)},
      a: {name: 'Alice', at: at(NOW - 1000)},
    });
    expect(typingLine(root)).toEqual(['Alice is typing...']);
  });

  it('shows at most two names when several are typing', async () => {
    const root = await render();
    emitTyping({
      a: {name: 'Alice', at: at(NOW)},
      b: {name: 'Bob', at: at(NOW)},
      c: {name: 'Cy', at: at(NOW)},
    });
    expect(typingLine(root)).toEqual(['Alice, Bob are typing...']);
  });

  it('ignores entries 6s old or older, and entries without a time', async () => {
    const root = await render();
    emitTyping({
      a: {name: 'Alice', at: at(NOW - 6000)},
      b: {name: 'Bob'},
      c: {name: 'Cy', at: at(NOW - 5999)},
    });
    expect(typingLine(root)).toEqual(['Cy is typing...']);
  });

  it('hides the line when nobody else is typing', async () => {
    const root = await render();
    emitTyping({a: {name: 'Alice', at: at(NOW)}});
    emitTyping(undefined);
    expect(hasText(root, 'typing...')).toBe(false);
  });

  it('keeps the last state when the chat document does not exist', async () => {
    const root = await render();
    emitTyping({a: {name: 'Alice', at: at(NOW)}});
    emitTyping(undefined, false);
    expect(typingLine(root)).toEqual(['Alice is typing...']);
  });
});
