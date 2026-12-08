/**
 * ChatModel's read markers, reactions, deletes and signed-out refusals against
 * the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the model moves to the modular API. The admin check (op-logged in Task 7b's
 * suites) is mocked here.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../GroupModel', () => ({
  GroupModel: {isGroupAdmin: jest.fn()},
}));
jest.mock('../ReportModel', () => ({ReportModel: {}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {ChatModel} from '../ChatModel';
import {GroupModel} from '../GroupModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const MSGS = 'group_chats/g1/messages';
const sentAt = Timestamp.fromMillis(2000);

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(false);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('markMessageAsRead, addReaction and removeReaction update dotted fields', async () => {
  seedDoc(`${MSGS}/m1`, {text: 'a'});

  await ChatModel.markMessageAsRead('g1', 'm1');
  await ChatModel.addReaction('g1', 'm1', 'heart');
  await ChatModel.removeReaction('g1', 'm1', 'heart');

  expect(getOpLog()).toEqual([
    {op: 'update', path: `${MSGS}/m1`, data: {'readBy.u1': true}},
    {
      op: 'update',
      path: `${MSGS}/m1`,
      data: {'reactions.heart': {__fv: 'arrayUnion', items: ['u1']}},
    },
    {
      op: 'update',
      path: `${MSGS}/m1`,
      data: {'reactions.heart': {__fv: 'arrayRemove', items: ['u1']}},
    },
  ]);
});

it('markGroupChatAsRead merges a literal readStatus.<uid> key and updatedAt', async () => {
  await ChatModel.markGroupChatAsRead('g1', 'm9');

  expect(getOpLog()).toEqual([
    {
      op: 'set',
      path: 'group_chats/g1',
      data: {
        'readStatus.u1': {lastReadAt: {__ts: NOW}, lastReadMessageId: 'm9'},
        updatedAt: {__ts: NOW},
      },
      options: {merge: true},
    },
  ]);
});

describe('deleteMessage', () => {
  it('deletes the last message and re-points lastMessage to the newest remaining one', async () => {
    seedDoc(`${MSGS}/m1`, {
      text: 'a',
      senderId: 'u2',
      senderName: 'S',
      sentAt: Timestamp.fromMillis(1000),
    });
    seedDoc(`${MSGS}/m2`, {text: 'b', senderId: 'u1', sentAt});
    seedDoc('group_chats/g1', {lastMessage: {text: 'b', sentAt}});

    await ChatModel.deleteMessage('g1', 'm2');

    expect(GroupModel.isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m2`},
      {op: 'delete', path: `${MSGS}/m2`},
      {op: 'get', path: 'group_chats/g1'},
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
        path: 'group_chats/g1',
        data: {
          lastMessage: {
            text: 'a',
            senderId: 'u2',
            senderName: 'S',
            sentAt: {__ts: 1000},
          },
        },
      },
    ]);
  });

  it('sets a system placeholder when no message remains', async () => {
    seedDoc(`${MSGS}/m2`, {text: 'b', senderId: 'u1', sentAt});
    seedDoc('group_chats/g1', {lastMessage: {text: 'b', sentAt}});

    await ChatModel.deleteMessage('g1', 'm2');

    expect(getOpLog()[4]).toEqual({
      op: 'update',
      path: 'group_chats/g1',
      data: {
        lastMessage: {
          text: 'No messages',
          senderId: 'system',
          senderName: 'System',
          sentAt: {__fv: 'serverTimestamp'},
        },
      },
    });
  });

  it('leaves the chat alone when the deleted message was not the last', async () => {
    seedDoc(`${MSGS}/m2`, {text: 'b', senderId: 'u2', sentAt});
    seedDoc('group_chats/g1', {lastMessage: {text: 'other', sentAt}});
    (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(true);

    await ChatModel.deleteMessage('g1', 'm2');

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m2`},
      {op: 'delete', path: `${MSGS}/m2`},
      {op: 'get', path: 'group_chats/g1'},
    ]);
  });

  it("refuses someone else's message for a non-admin without deleting", async () => {
    seedDoc(`${MSGS}/m2`, {text: 'b', senderId: 'u2', sentAt});

    await expect(ChatModel.deleteMessage('g1', 'm2')).rejects.toThrow(
      'Not authorized to delete this message',
    );
    expect(getOpLog()).toEqual([{op: 'get', path: `${MSGS}/m2`}]);
  });
});

it.each([
  ['markMessageAsRead', () => ChatModel.markMessageAsRead('g1', 'm1')],
  ['addReaction', () => ChatModel.addReaction('g1', 'm1', 'heart')],
  ['removeReaction', () => ChatModel.removeReaction('g1', 'm1', 'heart')],
  ['deleteMessage', () => ChatModel.deleteMessage('g1', 'm1')],
  ['markGroupChatAsRead', () => ChatModel.markGroupChatAsRead('g1')],
  ['initializeGroupChat', () => ChatModel.initializeGroupChat('g1')],
])(
  '%s refuses when signed out without touching Firestore',
  async (_name, call) => {
    setCurrentUser(null);

    await expect(call()).rejects.toThrow();
    expect(getOpLog()).toEqual([]);
  },
);
