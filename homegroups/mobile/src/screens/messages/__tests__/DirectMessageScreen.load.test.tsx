/**
 * DirectMessageScreen: thread initialization, the initial fetch, and what
 * renders per load state.
 */
import {
  THREAD,
  PEER,
  ME,
  ROUTE_THREAD,
  fetchRecentMessages,
  initializeThread,
  mockGoBack,
  mockLogger,
  mockThunks,
  msg,
  rerender,
  render,
  resetState,
  mockSelectedThreadIds,
  setCurrentUser,
  setMessagesInStore,
  setStore,
  setUp,
  mockSubscriptions,
} from '../../../__tests__/directMessageHarness';
import {
  alertCalls,
  has,
  hasText,
  listIds,
} from '../../../__tests__/directMessageQueries';

setUp();

describe('signed out', () => {
  it('alerts, goes back and never initializes a thread', async () => {
    setCurrentUser(null);
    await render();

    expect(alertCalls()).toEqual([['Error', 'You must be logged in']]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(initializeThread).not.toHaveBeenCalled();
    expect(fetchRecentMessages).not.toHaveBeenCalled();
    expect(mockSubscriptions).toHaveLength(0);
  });
});

describe('initialization', () => {
  it('initializes the thread between the signed-in user and the other user', async () => {
    await render();

    expect(initializeThread).toHaveBeenCalledTimes(1);
    expect(initializeThread).toHaveBeenCalledWith({
      userId1: ME,
      userId2: PEER,
    });
  });

  it('fetches recent messages for the thread id initialization returned, not the route one', async () => {
    await render();

    expect(fetchRecentMessages).toHaveBeenCalledTimes(1);
    expect(fetchRecentMessages).toHaveBeenCalledWith(THREAD);
    expect(alertCalls()).toEqual([]);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('selects messages by the route thread id first, then by the resolved one', async () => {
    await render();

    expect(mockSelectedThreadIds[0]).toBe(ROUTE_THREAD);
    expect(mockSelectedThreadIds.at(-1)).toBe(THREAD);
  });

  it('shows the messages stored under the resolved thread', async () => {
    resetState({
      messagesByThread: {
        [ROUTE_THREAD]: [msg('stale')],
        [THREAD]: [msg('m1'), msg('m2')],
      },
    });
    const root = await render();

    expect(listIds(root)).toEqual(['m1', 'm2']);
  });

  it('initializes only once across re-renders and store updates', async () => {
    await render();
    await rerender();
    setStore({status: 'succeeded'});
    await rerender();

    expect(initializeThread).toHaveBeenCalledTimes(1);
    expect(fetchRecentMessages).toHaveBeenCalledTimes(1);
  });

  it('keeps the route thread id while initialization is pending', async () => {
    mockThunks['dm/initializeThread'] = () => new Promise(() => {});
    await render();

    expect(mockSelectedThreadIds.every(id => id === ROUTE_THREAD)).toBe(true);
    expect(fetchRecentMessages).not.toHaveBeenCalled();
  });
});

describe('initialization failures', () => {
  it('alerts the error message and goes back when initializing fails', async () => {
    mockThunks['dm/initializeThread'] = () =>
      Promise.reject(new Error('You cannot message this user'));
    await render();

    expect(alertCalls()).toEqual([['Error', 'You cannot message this user']]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(fetchRecentMessages).not.toHaveBeenCalled();
    expect(mockSubscriptions).toHaveLength(0);
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error initializing thread',
      expect.any(Error),
    );
  });

  it('falls back to a generic message when the error has none', async () => {
    mockThunks['dm/initializeThread'] = () => Promise.reject({});
    await render();

    expect(alertCalls()).toEqual([['Error', 'Failed to load conversation']]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('falls back to a generic message when the error message is empty', async () => {
    mockThunks['dm/initializeThread'] = () => Promise.reject(new Error(''));
    await render();

    expect(alertCalls()).toEqual([['Error', 'Failed to load conversation']]);
  });

  it('alerts and goes back when the recent fetch fails, and opens no listener', async () => {
    mockThunks['dm/fetchRecent'] = () =>
      Promise.reject(new Error('fetch failed'));
    await render();

    expect(alertCalls()).toEqual([['Error', 'fetch failed']]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockSubscriptions).toHaveLength(0);
  });
});

describe('load states', () => {
  it('shows only a spinner while loading with no messages', async () => {
    resetState({status: 'loading'});
    const root = await render();

    expect(has(root, 'direct-message-screen')).toBe(false);
    expect(has(root, 'dm-message-list')).toBe(false);
    expect(root.findAllByType('ActivityIndicator' as any)).toHaveLength(1);
  });

  it('shows the list, not the spinner, while loading with messages', async () => {
    resetState({status: 'loading', messagesByThread: {[THREAD]: [msg('m1')]}});
    const root = await render();

    expect(has(root, 'direct-message-screen')).toBe(true);
    expect(listIds(root)).toEqual(['m1']);
  });

  it('leaves the spinner once loading ends', async () => {
    resetState({status: 'loading'});
    const root = await render();
    setStore({status: 'succeeded'});

    expect(has(root, 'direct-message-screen')).toBe(true);
  });

  it.each(['idle', 'succeeded', 'failed'])(
    'shows the empty conversation when status is %s with no messages',
    async status => {
      resetState({status});
        const root = await render();

      expect(has(root, 'direct-message-screen')).toBe(true);
      expect(hasText(root, 'Start the conversation')).toBe(true);
      expect(
        hasText(
          root,
          'Send a message to Test Peer to begin chatting. Your messages are private between the two of you.',
        ),
      ).toBe(true);
    },
  );

  it('hides the empty conversation once messages arrive', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);

    expect(hasText(root, 'Start the conversation')).toBe(false);
    expect(listIds(root)).toEqual(['m1']);
  });
});
