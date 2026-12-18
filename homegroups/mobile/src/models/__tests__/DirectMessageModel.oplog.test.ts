/**
 * DirectMessageModel thread creation, sends, reads, the message listener and
 * the conversation list against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the model moves to the modular API. Other members' names, photos and DM
 * consent come from the getMessagingProfiles callable (users docs are
 * owner-only), seeded here.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../GroupModel', () => ({GroupModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {DirectMessageModel} from '../DirectMessageModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const THREADS = 'direct_message_threads';
const MSGS = `${THREADS}/u1_u2/messages`;
const ts = {__fv: 'serverTimestamp'};
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  seedCall('getMessagingProfiles', {
    profiles: ['u1', 'u2', 'u3'].map(id => ({
      userId: id,
      displayName: `name-${id}`,
      photoUrl: null,
      acceptsDirectMessages: true,
    })),
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('initializeOrGetThread', () => {
  it('creates the thread in a transaction that reads it first', async () => {
    await expect(
      DirectMessageModel.initializeOrGetThread('u2', 'u1'),
    ).resolves.toBe('u1_u2');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${THREADS}/u1_u2`},
      {op: 'call', path: 'getMessagingProfiles', data: {userIds: ['u1']}},
      {op: 'tx.get', path: `${THREADS}/u1_u2`},
      {
        op: 'tx.set',
        path: `${THREADS}/u1_u2`,
        data: {
          participants: ['u2', 'u1'],
          lastMessage: {
            text: 'Conversation started',
            senderId: 'u2',
            sentAt: ts,
            read: {u2: true},
          },
          unreadCounts: {u2: 0, u1: 0},
          createdAt: ts,
          updatedAt: ts,
        },
      },
    ]);
  });

  it('returns an existing thread after one read', async () => {
    seedDoc(`${THREADS}/u1_u2`, {participants: ['u1', 'u2']});

    await DirectMessageModel.initializeOrGetThread('u1', 'u2');

    expect(getOpLog()).toEqual([{op: 'get', path: `${THREADS}/u1_u2`}]);
  });

  it('refuses users who share no group without writing', async () => {
    seedCall('getMessagingProfiles', {profiles: []});

    await expect(
      DirectMessageModel.initializeOrGetThread('u1', 'u2'),
    ).rejects.toThrow('You must be members of the same group');
    expect(getOpLog()).toEqual([
      {op: 'get', path: `${THREADS}/u1_u2`},
      {op: 'call', path: 'getMessagingProfiles', data: {userIds: ['u2']}},
    ]);
  });
});

// users/{uid} is readable only by its owner, so the other member's name, photo
// and DM consent come from the getMessagingProfiles callable, which returns
// them only for people who share a group with the caller.
describe('checkCanMessage', () => {
  it('allows a member who shares a group and accepts DMs, in one call', async () => {
    await expect(
      DirectMessageModel.checkCanMessage('u1', 'u2'),
    ).resolves.toEqual({canMessage: true});
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'getMessagingProfiles', data: {userIds: ['u2']}},
    ]);
  });

  it('refuses someone who turned DMs off', async () => {
    seedCall('getMessagingProfiles', {
      profiles: [
        {
          userId: 'u2',
          displayName: 'x',
          photoUrl: null,
          acceptsDirectMessages: false,
        },
      ],
    });

    await expect(
      DirectMessageModel.checkCanMessage('u1', 'u2'),
    ).resolves.toEqual({
      canMessage: false,
      reason: 'This user does not allow direct messages',
    });
  });

  it('refuses someone the callable leaves out (no shared group)', async () => {
    seedCall('getMessagingProfiles', {profiles: []});

    await expect(
      DirectMessageModel.checkCanMessage('u1', 'u2'),
    ).resolves.toEqual({
      canMessage: false,
      reason: 'You must be members of the same group to message each other',
    });
  });

  it('reports a failed check instead of throwing', async () => {
    failNext('call', new Error('unavailable'), 'getMessagingProfiles');

    await expect(
      DirectMessageModel.checkCanMessage('u1', 'u2'),
    ).resolves.toEqual({
      canMessage: false,
      reason: 'Error checking permissions',
    });
  });
});

describe('sendMessage', () => {
  it("writes the message, then updates lastMessage and increments the recipient's unread count", async () => {
    seedDoc(`${THREADS}/u1_u2`, {
      participants: ['u1', 'u2'],
      unreadCounts: {u1: 0, u2: 4},
    });

    const message = await DirectMessageModel.sendMessage('u1_u2', 'hello');

    expect(message.id).toBe('auto-1');
    expect(getOpLog()).toEqual([
      {op: 'get', path: `${THREADS}/u1_u2`},
      {
        op: 'set',
        path: `${MSGS}/auto-1`,
        data: {
          id: 'auto-1',
          senderId: 'u1',
          senderName: 'Pat',
          text: 'hello',
          sentAt: {__ts: NOW},
          read: {u1: true},
          reactions: {},
        },
      },
      {
        op: 'update',
        path: `${THREADS}/u1_u2`,
        data: {
          lastMessage: {
            text: 'hello',
            senderId: 'u1',
            sentAt: {__ts: NOW},
            read: {u1: true},
          },
          updatedAt: ts,
          'unreadCounts.u2': {__fv: 'increment', n: 1},
        },
      },
    ]);
  });

  it('initializes unreadCounts on a legacy thread without them', async () => {
    seedDoc(`${THREADS}/u1_u2`, {participants: ['u1', 'u2']});

    await DirectMessageModel.sendMessage('u1_u2', 'x'.repeat(120));

    const update = getOpLog()[2];
    expect(update.data.unreadCounts).toEqual({u1: 0, u2: 1});
    expect(update.data.lastMessage.text).toHaveLength(100);
  });

  it('refuses a non-participant and a signed-out user without writing', async () => {
    seedDoc(`${THREADS}/u2_u3`, {participants: ['u2', 'u3']});

    await expect(DirectMessageModel.sendMessage('u2_u3', 'x')).rejects.toThrow(
      'Not a participant in this thread',
    );
    setCurrentUser(null);
    await expect(DirectMessageModel.sendMessage('u1_u2', 'x')).rejects.toThrow(
      'User not authenticated',
    );
    expect(getOpLog()).toEqual([{op: 'get', path: `${THREADS}/u2_u3`}]);
  });
});

describe('reads', () => {
  beforeEach(() => {
    seedDoc(`${MSGS}/m1`, {text: 'a', sentAt: Timestamp.fromMillis(1000)});
    seedDoc(`${MSGS}/m2`, {text: 'b', sentAt: Timestamp.fromMillis(2000)});
    seedDoc(`${MSGS}/m3`, {text: 'c', sentAt: Timestamp.fromMillis(3000)});
  });

  it('getRecentMessages and getMessagesBefore keep their constraint order', async () => {
    const recent = await DirectMessageModel.getRecentMessages('u1_u2', 2);
    const before = await DirectMessageModel.getMessagesBefore('u1_u2', 'm3');

    expect(recent.map(m => m.id)).toEqual(['m2', 'm3']);
    expect(before.map(m => m.id)).toEqual(['m1', 'm2']);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['limit', 2],
        ],
      },
      {op: 'get', path: `${MSGS}/m3`},
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['where', 'sentAt', '<', {__ts: 3000}],
          ['limit', 20],
        ],
      },
    ]);
  });

  it('listenForMessages listens with the limit; errors go to the error callback', async () => {
    const callback = jest.fn();
    DirectMessageModel.listenForMessages('u1_u2', callback, {limit: 5});
    failNext('listen', new Error('denied'));
    const failed = jest.fn();
    DirectMessageModel.listenForMessages('u1_u2', failed);
    await flush();

    expect(callback.mock.calls[0][0].map((m: any) => m.id)).toEqual([
      'm1',
      'm2',
      'm3',
    ]);
    expect(failed).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      'Error listening for messages:',
      expect.any(Error),
    );
    expect(getOpLog().map(e => e.constraints)).toEqual([
      [
        ['orderBy', 'sentAt', 'desc'],
        ['limit', 5],
      ],
      [
        ['orderBy', 'sentAt', 'desc'],
        ['limit', 30],
      ],
    ]);
  });
});

it('getConversationsForUser queries threads containing the user, newest first', async () => {
  seedDoc(`${THREADS}/u1_u2`, {
    participants: ['u1', 'u2'],
    lastMessage: {text: 'old', sentAt: Timestamp.fromMillis(1000)},
    unreadCounts: {u1: 2},
  });
  seedDoc(`${THREADS}/u1_u3`, {
    participants: ['u3', 'u1'],
    lastMessage: {text: 'new', sentAt: Timestamp.fromMillis(5000)},
  });
  seedDoc(`${THREADS}/u2_u3`, {participants: ['u2', 'u3']});

  const conversations = await DirectMessageModel.getConversationsForUser('u1');

  expect(
    conversations.map(c => [c.threadId, c.otherUserName, c.unreadCount]),
  ).toEqual([
    ['u1_u3', 'name-u3', 0],
    ['u1_u2', 'name-u2', 2],
  ]);
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: THREADS,
      constraints: [['where', 'participants', 'array-contains', 'u1']],
    },
    {
      op: 'call',
      path: 'getMessagingProfiles',
      data: {userIds: ['u2', 'u3']},
    },
  ]);
});

// getMessagingProfiles leaves out anyone who no longer shares a group with the
// caller. Their thread is still listed, as Unknown, and a failed call doesn't
// empty the inbox.
it('getConversationsForUser lists a thread whose other member has no profile as Unknown', async () => {
  seedDoc(`${THREADS}/u1_u2`, {
    participants: ['u1', 'u2'],
    lastMessage: {text: 'hi', sentAt: Timestamp.fromMillis(1000)},
  });
  seedDoc(`${THREADS}/u1_u3`, {
    participants: ['u1', 'u3'],
    lastMessage: {text: 'hey', sentAt: Timestamp.fromMillis(5000)},
  });
  seedCall('getMessagingProfiles', {
    profiles: [
      {
        userId: 'u3',
        displayName: 'name-u3',
        photoUrl: 'https://example.com/u3.jpg',
        acceptsDirectMessages: true,
      },
    ],
  });

  const conversations = await DirectMessageModel.getConversationsForUser('u1');

  expect(
    conversations.map(c => [c.threadId, c.otherUserName, c.otherUserPhotoURL]),
  ).toEqual([
    ['u1_u3', 'name-u3', 'https://example.com/u3.jpg'],
    ['u1_u2', 'Unknown', undefined],
  ]);
});

it('getConversationsForUser still lists threads when the profiles call fails', async () => {
  seedDoc(`${THREADS}/u1_u2`, {
    participants: ['u1', 'u2'],
    lastMessage: {text: 'hi', sentAt: Timestamp.fromMillis(1000)},
  });
  failNext('call', new Error('unavailable'), 'getMessagingProfiles');

  const conversations = await DirectMessageModel.getConversationsForUser('u1');

  expect(conversations.map(c => [c.threadId, c.otherUserName])).toEqual([
    ['u1_u2', 'Unknown'],
  ]);
});
