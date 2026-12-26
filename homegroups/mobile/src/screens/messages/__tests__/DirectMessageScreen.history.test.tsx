/**
 * DirectMessageScreen: loading earlier messages on scroll, and the thread's
 * mute toggle in the header (users/{uid}.mutedThreads).
 */
import {
  ME,
  ROUTE_THREAD,
  THREAD,
  act,
  failNext,
  flush,
  fetchEarlierMessages,
  getOpLog,
  mockLogger,
  mockThunks,
  msg,
  readDoc,
  render,
  seedDoc,
  setCurrentUser,
  setMessagesInStore,
  setUp,
} from '../../../__tests__/directMessageHarness';
import {
  alertCalls,
  header,
  list,
  pressMute,
  scrollBegin,
} from '../../../__tests__/directMessageQueries';

setUp();

describe('loading earlier messages', () => {
  it('fetches messages before the first one when dragged at the top', async () => {
    const root = await render();
    setMessagesInStore([msg('oldest'), msg('newer')]);
    await scrollBegin(root, 0);

    expect(fetchEarlierMessages).toHaveBeenCalledTimes(1);
    expect(fetchEarlierMessages).toHaveBeenCalledWith({
      threadId: THREAD,
      beforeMessageId: 'oldest',
    });
  });

  it('also fetches when overscrolled past the top', async () => {
    const root = await render();
    setMessagesInStore([msg('oldest')]);
    await scrollBegin(root, -20);

    expect(fetchEarlierMessages).toHaveBeenCalledTimes(1);
  });

  it('does not fetch when the drag starts below the top', async () => {
    const root = await render();
    setMessagesInStore([msg('oldest')]);
    await scrollBegin(root, 1);

    expect(fetchEarlierMessages).not.toHaveBeenCalled();
  });

  it('does not fetch with no messages', async () => {
    const root = await render();
    await scrollBegin(root, 0);

    expect(fetchEarlierMessages).not.toHaveBeenCalled();
  });

  it('shows a spinner while fetching and ignores further drags', async () => {
    let finish!: () => void;
    mockThunks['dm/fetchEarlier'] = () =>
      new Promise<void>(resolve => {
        finish = resolve;
      });
    const root = await render();
    setMessagesInStore([msg('oldest')]);
    await scrollBegin(root, 0);

    expect(list(root).props.ListHeaderComponent).toBeTruthy();
    await scrollBegin(root, 0);
    expect(fetchEarlierMessages).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish();
      await flush();
    });
    expect(list(root).props.ListHeaderComponent).toBeUndefined();
  });

  it('logs a failed fetch without alerting and allows another try', async () => {
    mockThunks['dm/fetchEarlier'] = () => Promise.reject(new Error('nope'));
    const root = await render();
    setMessagesInStore([msg('oldest')]);
    await scrollBegin(root, 0);

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error loading earlier messages',
      expect.any(Error),
    );
    expect(alertCalls()).toEqual([]);
    expect(list(root).props.ListHeaderComponent).toBeUndefined();

    await scrollBegin(root, 0);
    expect(fetchEarlierMessages).toHaveBeenCalledTimes(2);
  });
});

describe('mute', () => {
  it('reads mute state for the route thread, then for the resolved thread', async () => {
    seedDoc(`users/${ME}`, {mutedThreads: []});
    await render();

    expect(getOpLog()).toEqual([
      {op: 'get', path: `users/${ME}`},
      {op: 'get', path: `users/${ME}`},
    ]);
  });

  it('shows a grey bell-off when the resolved thread is muted', async () => {
    seedDoc(`users/${ME}`, {mutedThreads: [THREAD]});
    await render();

    expect(header().icon).toEqual(
      expect.objectContaining({name: 'bell-off', color: '#9E9E9E'}),
    );
  });

  it('is unmuted when only the route thread id is muted', async () => {
    seedDoc(`users/${ME}`, {mutedThreads: [ROUTE_THREAD]});
    await render();

    expect(header().icon.name).toBe('bell');
  });

  it('is unmuted when the user doc has no mutedThreads or is missing', async () => {
    await render();

    expect(header().icon.name).toBe('bell');
  });

  it('mutes the resolved thread, then unmutes it', async () => {
    seedDoc(`users/${ME}`, {mutedThreads: ['other-thread']});
    await render();
    await pressMute();

    expect(readDoc(`users/${ME}`)).toEqual({
      mutedThreads: ['other-thread', THREAD],
    });
    expect(header().icon.name).toBe('bell-off');

    await pressMute();
    expect(readDoc(`users/${ME}`)).toEqual({mutedThreads: ['other-thread']});
    expect(header().icon.name).toBe('bell');
  });

  it('alerts and keeps the state when the update fails', async () => {
    seedDoc(`users/${ME}`, {mutedThreads: []});
    await render();
    failNext('update', new Error('denied'), `users/${ME}`);
    await pressMute();

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to update mute settings.'],
    ]);
    expect(header().icon.name).toBe('bell');
  });

  it('ignores a failed mute read', async () => {
    failNext('get', new Error('denied'), `users/${ME}`);
    seedDoc(`users/${ME}`, {mutedThreads: []});
    await render();

    expect(alertCalls()).toEqual([]);
    expect(header().icon.name).toBe('bell');
  });

  it('touches no user doc when signed out', async () => {
    setCurrentUser(null);
    await render();
    await pressMute();

    expect(getOpLog()).toEqual([]);
  });
});
