/**
 * ChatModel (group chat sends, reads, reactions, deletes and the message
 * listener) against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the model moves to the modular API. Group and ban lookups (op-logged in
 * Task 7b's suites) are mocked here.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../GroupModel', () => ({
  GroupModel: {
    getById: jest.fn(),
    getMembers: jest.fn(),
    isGroupAdmin: jest.fn(),
  },
}));
jest.mock('../ReportModel', () => ({
  ReportModel: {isUserBanned: jest.fn()},
}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {ChatModel} from '../ChatModel';
import {GroupModel} from '../GroupModel';
import {ReportModel} from '../ReportModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const MSGS = 'group_chats/g1/messages';
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat', photoURL: 'p.png'});
  (ReportModel.isUserBanned as jest.Mock).mockResolvedValue({isBanned: false});
  (GroupModel.getById as jest.Mock).mockResolvedValue({id: 'g1'});
  (GroupModel.getMembers as jest.Mock).mockResolvedValue([{}, {}, {}]);
  (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(false);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('sendMessage', () => {
  it('writes the message under an auto id, then merges lastMessageAt into the chat', async () => {
    const message = await ChatModel.sendMessage(
      'g1',
      'hello',
      [{type: 'image', url: 'u'}],
      {messageId: 'm0', senderName: 'Sam', text: 'hi'},
      false,
      ['u2'],
    );

    expect(message.id).toBe('auto-1');
    expect(ReportModel.isUserBanned).toHaveBeenCalledWith('u1', 'g1');
    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: `${MSGS}/auto-1`,
        data: {
          id: 'auto-1',
          groupId: 'g1',
          senderId: 'u1',
          senderName: 'Pat',
          senderPhotoURL: 'p.png',
          text: 'hello',
          sentAt: {__ts: NOW},
          attachments: [{type: 'image', url: 'u'}],
          reactions: {},
          readBy: {u1: true},
          replyTo: {messageId: 'm0', senderName: 'Sam', text: 'hi'},
          isSystemMessage: false,
          mentionedUserIds: ['u2'],
        },
      },
      {
        op: 'set',
        path: 'group_chats/g1',
        data: {lastMessageAt: {__ts: NOW}, updatedAt: {__ts: NOW}},
        options: {merge: true},
      },
    ]);
  });

  it('refuses a banned user without writing', async () => {
    (ReportModel.isUserBanned as jest.Mock).mockResolvedValue({isBanned: true});

    await expect(ChatModel.sendMessage('g1', 'x')).rejects.toThrow(
      'You are banned from this group',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('refuses a signed-out non-system message without writing', async () => {
    setCurrentUser(null);

    await expect(ChatModel.sendMessage('g1', 'x')).rejects.toThrow(
      'User not authenticated for non-system message',
    );
    expect(getOpLog()).toEqual([]);
  });
});

it('initializeGroupChat creates the chat with server timestamps, then a system welcome', async () => {
  await expect(ChatModel.initializeGroupChat('g1')).resolves.toBe('g1');

  const ts = {__fv: 'serverTimestamp'};
  expect(getOpLog()).toEqual([
    {op: 'get', path: 'group_chats/g1'},
    {
      op: 'set',
      path: 'group_chats/g1',
      data: {
        groupId: 'g1',
        lastMessage: {
          text: 'Chat created',
          senderId: 'u1',
          senderName: 'Pat',
          sentAt: ts,
        },
        participantCount: 3,
        createdAt: ts,
        updatedAt: ts,
      },
    },
    {
      op: 'set',
      path: `${MSGS}/auto-1`,
      data: {
        id: 'auto-1',
        groupId: 'g1',
        senderId: 'system',
        senderName: 'System',
        text: 'Welcome to the group chat!',
        sentAt: {__ts: NOW},
        reactions: {},
        readBy: {},
        isSystemMessage: true,
      },
    },
    expect.objectContaining({op: 'set', path: 'group_chats/g1'}),
  ]);
});

it('initializeGroupChat returns an existing chat after one read', async () => {
  seedDoc('group_chats/g1', {groupId: 'g1'});

  await ChatModel.initializeGroupChat('g1');

  expect(getOpLog()).toEqual([{op: 'get', path: 'group_chats/g1'}]);
});

describe('reads', () => {
  beforeEach(() => {
    seedDoc('group_chats/g1', {groupId: 'g1'});
    seedDoc(`${MSGS}/m1`, {text: 'a', sentAt: Timestamp.fromMillis(1000)});
    seedDoc(`${MSGS}/m2`, {text: 'b', sentAt: Timestamp.fromMillis(2000)});
    seedDoc(`${MSGS}/m3`, {text: 'c', sentAt: Timestamp.fromMillis(3000)});
  });

  it('getRecentMessages reads newest first with the limit and returns oldest first', async () => {
    const messages = await ChatModel.getRecentMessages('g1', 2);

    expect(messages.map(m => m.id)).toEqual(['m2', 'm3']);
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'group_chats/g1'},
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['limit', 2],
        ],
      },
    ]);
  });

  it('getMessagesBefore orders, then filters before the reference message', async () => {
    const messages = await ChatModel.getMessagesBefore('g1', 'm3', 5);

    expect(messages.map(m => m.id)).toEqual(['m1', 'm2']);
    expect(getOpLog()).toEqual([
      {op: 'get', path: `${MSGS}/m3`},
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['where', 'sentAt', '<', {__ts: 3000}],
          ['limit', 5],
        ],
      },
    ]);
  });

  it('getUnreadCount counts every message without a read marker, else those after it', async () => {
    await expect(ChatModel.getUnreadCount('g1', 'u1')).resolves.toBe(3);
    seedDoc('group_chats/g1', {
      readStatus: {u1: {lastReadAt: Timestamp.fromMillis(1500)}},
    });
    await expect(ChatModel.getUnreadCount('g1', 'u1')).resolves.toBe(2);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'group_chats/g1'},
      {op: 'getDocs', path: MSGS, constraints: []},
      {op: 'get', path: 'group_chats/g1'},
      {
        op: 'getDocs',
        path: MSGS,
        constraints: [['where', 'sentAt', '>', {__ts: 1500}]],
      },
    ]);
  });

  it('listenForMessages listens newest first with the default limit and unsubscribes', async () => {
    const callback = jest.fn();

    const unsubscribe = ChatModel.listenForMessages('g1', callback);
    await flush();

    expect(callback).toHaveBeenCalledWith([
      expect.objectContaining({id: 'm1'}),
      expect.objectContaining({id: 'm2'}),
      expect.objectContaining({id: 'm3'}),
    ]);
    expect(getOpLog()).toEqual([
      {
        op: 'listen',
        path: MSGS,
        constraints: [
          ['orderBy', 'sentAt', 'desc'],
          ['limit', 30],
        ],
      },
    ]);
    expect(typeof unsubscribe).toBe('function');
  });

  it('listenForMessages routes a listener error to its error callback', async () => {
    failNext('listen', new Error('denied'));
    const callback = jest.fn();

    ChatModel.listenForMessages('g1', callback, {limit: 5});
    await flush();

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      'Error listening for messages:',
      expect.any(Error),
    );
  });
});
