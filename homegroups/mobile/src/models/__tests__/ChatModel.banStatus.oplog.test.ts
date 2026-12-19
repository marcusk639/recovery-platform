/**
 * ChatModel.sendMessage's ban check, end to end through the real ReportModel,
 * against the normalized Firebase operation log.
 *
 * The rules deny user_bans reads to plain members, so a send that queried
 * user_bans first failed for every non-super-admin before writing. The ban
 * check now goes through the getMyBanStatus callable, and the send must never
 * read user_bans. (ChatModel.oplog.test.ts mocks ReportModel; this suite does
 * not.)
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
jest.mock('../GroupModel', () => ({
  GroupModel: {
    getById: jest.fn(),
    getMembers: jest.fn(),
    isGroupAdmin: jest.fn(),
  },
}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {ChatModel} from '../ChatModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const banCall = {op: 'call', path: 'getMyBanStatus', data: {groupId: 'g1'}};

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  // An active ban the client must not read: only the callable decides.
  seedDoc('user_bans/b1', {userId: 'u1', groupId: 'g1', isActive: true});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('asks getMyBanStatus, then writes the message and the chat marker', async () => {
  seedCall('getMyBanStatus', {isBanned: false, expiresAt: null});

  await ChatModel.sendMessage('g1', 'hello');

  expect(getOpLog().map(e => [e.op, e.path])).toEqual([
    ['call', 'getMyBanStatus'],
    ['set', 'group_chats/g1/messages/auto-1'],
    ['set', 'group_chats/g1'],
  ]);
  expect(getOpLog()[0]).toEqual(banCall);
});

it('refuses a temporarily banned user with the expiry date, writing nothing', async () => {
  const expiresAt = '2026-03-20T00:00:00.000Z';
  seedCall('getMyBanStatus', {isBanned: true, expiresAt});

  await expect(ChatModel.sendMessage('g1', 'x')).rejects.toThrow(
    `You are temporarily banned from this group until ${new Date(
      expiresAt,
    ).toLocaleDateString()}`,
  );
  expect(getOpLog()).toEqual([banCall]);
});

it('refuses a permanently banned user, writing nothing', async () => {
  seedCall('getMyBanStatus', {isBanned: true, expiresAt: null});

  await expect(ChatModel.sendMessage('g1', 'x')).rejects.toThrow(
    'You are banned from this group',
  );
  expect(getOpLog()).toEqual([banCall]);
});

it('still sends when the callable fails (not deployed, offline)', async () => {
  const error = Object.assign(new Error('NOT_FOUND'), {
    code: 'functions/not-found',
  });
  failNext('call', error, 'getMyBanStatus');

  await ChatModel.sendMessage('g1', 'hello');

  expect(getOpLog().map(e => [e.op, e.path])).toEqual([
    ['call', 'getMyBanStatus'],
    ['set', 'group_chats/g1/messages/auto-1'],
    ['set', 'group_chats/g1'],
  ]);
});
