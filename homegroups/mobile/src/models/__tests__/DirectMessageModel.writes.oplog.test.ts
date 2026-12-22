/**
 * DirectMessageModel read markers, reactions and deletes against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the model moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../UserModel', () => ({UserModel: {}}));
jest.mock('../GroupModel', () => ({GroupModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {DirectMessageModel} from '../DirectMessageModel';

const THREAD = 'direct_message_threads/u1_u2';
const MSGS = `${THREAD}/messages`;
const ts = {__fv: 'serverTimestamp'};
const last = Timestamp.fromMillis(3000);

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.restoreAllMocks();
});

describe('markMessageAsRead', () => {
  it('marks the message, the thread lastMessage and decrements the unread count', async () => {
    seedDoc(`${MSGS}/m3`, {text: 'c', sentAt: last, read: {u2: true}});
    seedDoc(THREAD, {
      participants: ['u1', 'u2'],
      lastMessage: {sentAt: last},
      unreadCounts: {u1: 2, u2: 0},
    });

    await DirectMessageModel.markMessageAsRead('u1_u2', 'm3');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m3`},
      {op: 'update', path: `${MSGS}/m3`, data: {'read.u1': true}},
      {op: 'get', path: THREAD},
      {
        op: 'update',
        path: THREAD,
        data: {
          'lastMessage.read.u1': true,
          'unreadCounts.u1': {__fv: 'increment', n: -1},
        },
      },
    ]);
  });

  it('initializes legacy unreadCounts, and skips the thread write when nothing changes', async () => {
    seedDoc(`${MSGS}/m1`, {text: 'a', sentAt: Timestamp.fromMillis(1000)});
    seedDoc(THREAD, {participants: ['u1', 'u2'], lastMessage: {sentAt: last}});

    await DirectMessageModel.markMessageAsRead('u1_u2', 'm1');
    seedDoc(`${MSGS}/m1`, {read: {u1: true}});
    await DirectMessageModel.markMessageAsRead('u1_u2', 'm1');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m1`},
      {op: 'update', path: `${MSGS}/m1`, data: {'read.u1': true}},
      {op: 'get', path: THREAD},
      {op: 'update', path: THREAD, data: {unreadCounts: {u1: 0, u2: 0}}},
      {op: 'get', path: `${MSGS}/m1`},
      {op: 'update', path: `${MSGS}/m1`, data: {'read.u1': true}},
      {op: 'get', path: THREAD},
    ]);
  });
});

it('addReaction and removeReaction update the dotted reaction field', async () => {
  seedDoc(`${MSGS}/m1`, {text: 'a'});

  await DirectMessageModel.addReaction('u1_u2', 'm1', 'pray');
  await DirectMessageModel.removeReaction('u1_u2', 'm1', 'pray');

  expect(getOpLog()).toEqual([
    {
      op: 'update',
      path: `${MSGS}/m1`,
      data: {'reactions.pray': {__fv: 'arrayUnion', items: ['u1']}},
    },
    {
      op: 'update',
      path: `${MSGS}/m1`,
      data: {'reactions.pray': {__fv: 'arrayRemove', items: ['u1']}},
    },
  ]);
});

describe('deleteMessage', () => {
  it("deletes an unread last message, decrements the recipient's count and re-points lastMessage", async () => {
    seedDoc(`${MSGS}/m1`, {
      text: 'a',
      senderId: 'u2',
      sentAt: Timestamp.fromMillis(1000),
      read: {u2: true},
    });
    seedDoc(`${MSGS}/m3`, {text: 'c', senderId: 'u1', sentAt: last});
    seedDoc(THREAD, {
      participants: ['u1', 'u2'],
      lastMessage: {sentAt: last},
      unreadCounts: {u2: 1},
    });

    await DirectMessageModel.deleteMessage('u1_u2', 'm3');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m3`},
      {op: 'get', path: THREAD},
      {op: 'delete', path: `${MSGS}/m3`},
      {
        op: 'update',
        path: THREAD,
        data: {'unreadCounts.u2': {__fv: 'increment', n: -1}},
      },
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['limit', 1],
        ],
      },
      {
        op: 'update',
        path: THREAD,
        data: {
          lastMessage: {
            text: 'a',
            senderId: 'u2',
            sentAt: {__ts: 1000},
            read: {u2: true},
          },
          updatedAt: ts,
        },
      },
    ]);
  });

  it('resets lastMessage when the only message is deleted', async () => {
    seedDoc(`${MSGS}/m3`, {
      text: 'c',
      senderId: 'u1',
      sentAt: last,
      read: {u2: true},
    });
    seedDoc(THREAD, {participants: ['u1', 'u2'], lastMessage: {sentAt: last}});

    await DirectMessageModel.deleteMessage('u1_u2', 'm3');

    expect(getOpLog().slice(2)).toEqual([
      {op: 'delete', path: `${MSGS}/m3`},
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['limit', 1],
        ],
      },
      {
        op: 'update',
        path: THREAD,
        data: {
          lastMessage: {
            text: 'Conversation started',
            senderId: 'u1',
            sentAt: ts,
            read: {u1: true},
          },
          updatedAt: ts,
        },
      },
    ]);
  });

  it("refuses someone else's message without deleting", async () => {
    seedDoc(`${MSGS}/m1`, {text: 'a', senderId: 'u2'});

    await expect(
      DirectMessageModel.deleteMessage('u1_u2', 'm1'),
    ).rejects.toThrow('Not authorized to delete this message');
    expect(getOpLog()).toEqual([{op: 'get', path: `${MSGS}/m1`}]);
  });
});

it.each([
  ['markMessageAsRead', () => DirectMessageModel.markMessageAsRead('t', 'm')],
  ['addReaction', () => DirectMessageModel.addReaction('t', 'm', 'pray')],
  ['removeReaction', () => DirectMessageModel.removeReaction('t', 'm', 'x')],
  ['deleteMessage', () => DirectMessageModel.deleteMessage('t', 'm')],
])(
  '%s refuses when signed out without touching Firestore',
  async (_name, call) => {
    setCurrentUser(null);

    await expect(call()).rejects.toThrow('User not authenticated');
    expect(getOpLog()).toEqual([]);
  },
);
