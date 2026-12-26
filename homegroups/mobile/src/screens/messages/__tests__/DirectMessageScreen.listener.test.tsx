/**
 * DirectMessageScreen: the live message listener (when it opens, what it
 * dispatches, that it never leaks) and the read receipts it sends.
 */
import {
  ME,
  PEER,
  THREAD,
  act,
  DirectMessageModel,
  markMessageAsRead,
  mockDispatch,
  mockLogger,
  mockSubscriptions,
  mockThunks,
  msg,
  openSubscriptions,
  render,
  rerender,
  setMessages,
  setMessagesInStore,
  setUp,
  unmountAll,
} from '../../../__tests__/directMessageHarness';
import {longPress, type} from '../../../__tests__/directMessageQueries';
import type {DirectMessage} from '../../../types';

setUp();

const deliver = (messages: DirectMessage[], at = 0) =>
  act(() => mockSubscriptions[at].onMessages(messages));

describe('subscribing', () => {
  it('opens one listener on the resolved thread with a 50-message limit', async () => {
    await render();

    expect(DirectMessageModel.listenForMessages).toHaveBeenCalledTimes(1);
    expect(mockSubscriptions).toHaveLength(1);
    expect(mockSubscriptions[0].threadId).toBe(THREAD);
    expect(mockSubscriptions[0].options).toEqual({limit: 50});
  });

  it('waits for the recent fetch to finish before listening', async () => {
    let finish!: () => void;
    mockThunks['dm/fetchRecent'] = () =>
      new Promise<void>(resolve => {
        finish = resolve;
      });
    await render();
    expect(mockSubscriptions).toHaveLength(0);

    await act(async () => {
      finish();
    });
    expect(mockSubscriptions).toHaveLength(1);
  });

  it('does not listen while initialization is pending', async () => {
    mockThunks['dm/initializeThread'] = () => new Promise(() => {});
    await render();

    expect(mockSubscriptions).toHaveLength(0);
  });

  it('keeps a single open listener across re-renders, typing and selection', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);
    type(root, 'draft');
    longPress(root, 'm1');
    await rerender();

    expect(openSubscriptions()).toHaveLength(1);
  });

  it('closes every listener it opened on unmount', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);
    type(root, 'draft');
    unmountAll();

    expect(mockSubscriptions.length).toBeGreaterThan(0);
    expect(openSubscriptions()).toHaveLength(0);
    mockSubscriptions.forEach(s =>
      expect(s.unsubscribe).toHaveBeenCalledTimes(1),
    );
  });
});

describe('delivered messages', () => {
  it('stores each delivery under the resolved thread', async () => {
    await render();
    const batch = [msg('m1'), msg('m2', {senderId: ME})];
    deliver(batch);

    expect(setMessages).toHaveBeenCalledWith({
      threadId: THREAD,
      messages: batch,
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'dm/setMessages',
      arg: {threadId: THREAD, messages: batch},
    });
  });

  it('stores an empty delivery too', async () => {
    await render();
    deliver([]);

    expect(setMessages).toHaveBeenCalledWith({threadId: THREAD, messages: []});
    expect(markMessageAsRead).not.toHaveBeenCalled();
  });
});

describe('read receipts', () => {
  it("marks the other person's unread messages as read, one dispatch each", async () => {
    await render();
    deliver([msg('m1'), msg('m2', {read: {[PEER]: true}})]);

    expect(markMessageAsRead).toHaveBeenCalledTimes(2);
    expect(markMessageAsRead).toHaveBeenNthCalledWith(1, {
      threadId: THREAD,
      messageId: 'm1',
    });
    expect(markMessageAsRead).toHaveBeenNthCalledWith(2, {
      threadId: THREAD,
      messageId: 'm2',
    });
  });

  it('never marks my own messages', async () => {
    await render();
    deliver([msg('mine', {senderId: ME, read: {}})]);

    expect(markMessageAsRead).not.toHaveBeenCalled();
  });

  it('skips messages I have already read', async () => {
    await render();
    deliver([
      msg('seen', {read: {[ME]: true}}),
      msg('unseen', {read: {[ME]: false}}),
    ]);

    expect(markMessageAsRead).toHaveBeenCalledTimes(1);
    expect(markMessageAsRead).toHaveBeenCalledWith({
      threadId: THREAD,
      messageId: 'unseen',
    });
  });

  it('marks messages with no read map at all', async () => {
    await render();
    deliver([msg('noread', {read: undefined as any})]);

    expect(markMessageAsRead).toHaveBeenCalledWith({
      threadId: THREAD,
      messageId: 'noread',
    });
  });

  it('marks again on a later delivery while still unread', async () => {
    await render();
    deliver([msg('m1')]);
    deliver([msg('m1')]);

    expect(markMessageAsRead).toHaveBeenCalledTimes(2);
  });

  it('does not unwrap the read dispatch, and logs a throw without stopping', async () => {
    await render();
    let calls = 0;
    mockDispatch.mockImplementation(((a: {type: string}) => {
      if (a.type === 'dm/markRead' && calls++ === 0) {
        throw new Error('read failed');
      }
      return {unwrap: () => Promise.resolve()};
    }) as any);
    deliver([msg('m1'), msg('m2')]);

    expect(markMessageAsRead).toHaveBeenCalledTimes(2);
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error marking message as read',
      expect.any(Error),
    );
  });
});
