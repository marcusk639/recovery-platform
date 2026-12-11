/**
 * DirectMessageModel thread creation, sends, reads, the message listener and
 * the conversation list against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the model moves to the modular API. User lookups (op-logged in Task 1's
 * UserModel suite) are mocked here.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../UserModel', () => ({UserModel: {getById: jest.fn()}}));
jest.mock('../GroupModel', () => ({GroupModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {DirectMessageModel} from '../DirectMessageModel';
import {UserModel} from '../UserModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const THREADS = 'direct_message_threads';
const MSGS = `${THREADS}/u1_u2/messages`;
const ts = {__fv: 'serverTimestamp'};
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  (UserModel.getById as jest.Mock).mockImplementation(async (id: string) => ({
    id,
    displayName: `name-${id}`,
    homeGroups: ['g1'],
  }));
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
    (UserModel.getById as jest.Mock).mockImplementation(async (id: string) => ({
      id,
      homeGroups: [id],
    }));

    await expect(
      DirectMessageModel.initializeOrGetThread('u1', 'u2'),
    ).rejects.toThrow('You must be members of the same group');
    expect(getOpLog()).toEqual([{op: 'get', path: `${THREADS}/u1_u2`}]);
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
  ]);
});
