/**
 * Characterization of sponsorshipSlice's sponsor-chat thunks at the
 * Firestore boundary: the chat path, ordering, message shapes, payloads,
 * state and rejections. Oddities are pinned as they are, with a comment.
 */
import {
  SERVER_TIMESTAMP,
  buildStore,
  failOn,
  fakeTimestamp,
  fetchSponsorChatMessages,
  firestoreCalls,
  querySnapshot,
  resetSponsorshipHarness,
  respondTo,
  sendSponsorChatMessage,
} from './sponsorshipHarness';

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
});

describe('fetchSponsorChatMessages', () => {
  const arg = {groupId: 'group-1', sponsorId: 'zed', sponseeId: 'amy'};

  // ODDITY: groupId is accepted but unused; the chat id is the sorted pair.
  it('reads sponsorChats/{sorted ids}/messages ordered by timestamp asc', async () => {
    await buildStore().dispatch(fetchSponsorChatMessages(arg));
    expect(firestoreCalls()).toEqual([
      {
        op: 'get',
        path: 'sponsorChats/amy_zed/messages',
        constraints: [['orderBy', 'timestamp', 'asc']],
      },
    ]);
  });

  it('maps messages (timestamp via toDate) into state under the chat id', async () => {
    respondTo(
      'get',
      'sponsorChats/amy_zed/messages',
      querySnapshot([
        {
          id: 'm1',
          data: {
            text: 'hi',
            senderId: 'amy',
            timestamp: fakeTimestamp('2026-01-01T10:00:00Z'),
            isRead: true,
            extra: 'dropped',
          },
        },
      ]),
    );
    const store = buildStore();
    const result: any = await store.dispatch(fetchSponsorChatMessages(arg));
    const messages = [
      {
        id: 'm1',
        text: 'hi',
        senderId: 'amy',
        timestamp: new Date('2026-01-01T10:00:00Z'),
        isRead: true,
      },
    ];
    expect(result.payload).toEqual({
      sponsorId: 'zed',
      sponseeId: 'amy',
      messages,
    });
    expect(store.getState().sponsorship.chatMessages).toEqual({
      amy_zed: messages,
    });
  });

  // ODDITY: no try/catch and no rejected reducer: the error rides on
  // action.error, and state.error / loading are untouched.
  it('rejects via action.error without touching state', async () => {
    failOn('get', 'sponsorChats/amy_zed/messages', new Error('chat denied'));
    const store = buildStore();
    const result: any = await store.dispatch(fetchSponsorChatMessages(arg));
    expect(result.type).toBe('sponsorship/fetchChatMessages/rejected');
    expect(result.payload).toBeUndefined();
    expect(result.error.message).toBe('chat denied');
    expect(store.getState().sponsorship).toMatchObject({
      loading: false,
      error: null,
    });
  });
});

describe('sendSponsorChatMessage', () => {
  const arg = {
    groupId: 'g',
    sponsorId: 'zed',
    sponseeId: 'amy',
    message: 'hello',
    senderId: 'amy',
  };

  it('adds an unread message with a server timestamp and appends a local copy', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(sendSponsorChatMessage(arg));
    expect(firestoreCalls()).toEqual([
      {
        op: 'add',
        path: 'sponsorChats/amy_zed/messages',
        data: {
          text: 'hello',
          senderId: 'amy',
          timestamp: SERVER_TIMESTAMP,
          isRead: false,
        },
      },
    ]);
    expect(result.payload).toEqual({
      sponsorId: 'zed',
      sponseeId: 'amy',
      message: 'hello',
      senderId: 'amy',
    });
    // ODDITY: the local copy gets a Date.now() id, not the Firestore doc id.
    expect(store.getState().sponsorship.chatMessages.amy_zed).toEqual([
      {
        id: expect.stringMatching(/^\d+$/),
        text: 'hello',
        senderId: 'amy',
        timestamp: expect.any(Date),
        isRead: false,
      },
    ]);
  });

  it('rejects via action.error without touching state', async () => {
    failOn('add', 'sponsorChats/amy_zed/messages', new Error('send denied'));
    const store = buildStore();
    const result: any = await store.dispatch(sendSponsorChatMessage(arg));
    expect(result.error.message).toBe('send denied');
    expect(store.getState().sponsorship.chatMessages).toEqual({});
    expect(store.getState().sponsorship.error).toBeNull();
  });
});
