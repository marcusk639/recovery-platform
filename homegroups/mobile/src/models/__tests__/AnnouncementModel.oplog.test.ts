/**
 * AnnouncementModel (create, update, pin management, delete, reads and the
 * read-receipt transaction) against the normalized Firebase operation log.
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
jest.mock('../GroupModel', () => ({GroupModel: {isGroupAdmin: jest.fn()}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {AnnouncementModel} from '../AnnouncementModel';
import {GroupModel} from '../GroupModel';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const A = 'announcements';
const at = (ms: number) => Timestamp.fromMillis(ms);

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
  (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const seedPinned = () => {
  seedDoc(`${A}/p1`, {groupId: 'g1', isPinned: true, createdAt: at(1000)});
  seedDoc(`${A}/p2`, {groupId: 'g1', isPinned: true, createdAt: at(2000)});
  seedDoc(`${A}/p3`, {groupId: 'g1', isPinned: true, createdAt: at(3000)});
};
const pinnedQuery = {
  op: 'getDocs',
  path: A,
  constraints: [
    ['where', 'groupId', '==', 'g1'],
    ['where', 'isPinned', '==', true],
    ['orderBy', 'createdAt', 'asc'],
  ],
};

describe('createAnnouncement', () => {
  it('sets a published announcement under an auto id after the admin check', async () => {
    const created = await AnnouncementModel.createAnnouncement('g1', {
      title: 'T',
      content: 'C',
      userId: 'u1',
      memberId: 'mem1',
      expiresAt: new Date(NOW + 1000),
    });

    expect(created.id).toBe('auto-1');
    expect(GroupModel.isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: `${A}/auto-1`,
        data: {
          groupId: 'g1',
          userId: 'u1',
          memberId: 'mem1',
          title: 'T',
          content: 'C',
          isPinned: false,
          createdAt: {__ts: NOW},
          updatedAt: {__ts: NOW},
          createdBy: 'u1',
          authorName: 'Pat',
          expiresAt: {__ts: NOW + 1000},
          status: 'published',
          publishedAt: {__ts: NOW},
        },
      },
    ]);
  });

  it('marks a future announcement scheduled, without publishedAt', async () => {
    await AnnouncementModel.createAnnouncement('g1', {
      title: 'T',
      content: 'C',
      userId: 'u1',
      memberId: 'mem1',
      isPinned: true,
      scheduledFor: new Date(NOW + 5000),
    });

    const {data} = getOpLog()[0];
    expect(data.status).toBe('scheduled');
    expect(data.scheduledFor).toEqual({__ts: NOW + 5000});
    expect(data.isPinned).toBe(true);
    expect(data).not.toHaveProperty('publishedAt');
  });

  it('refuses a non-admin and a signed-out user without writing', async () => {
    const input = {title: 'T', content: 'C', userId: 'u1', memberId: 'm'};
    (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(false);
    await expect(
      AnnouncementModel.createAnnouncement('g1', input),
    ).rejects.toThrow('User does not have permission to create announcements.');
    setCurrentUser(null);
    await expect(
      AnnouncementModel.createAnnouncement('g1', input),
    ).rejects.toThrow('Authentication required.');
    expect(getOpLog()).toEqual([]);
  });
});

describe('create / update / delete', () => {
  it('create adds the announcement and unpins the oldest when a fourth is pinned', async () => {
    seedPinned();

    const created = await AnnouncementModel.create({
      id: 'caller-id',
      groupId: 'g1',
      title: 'New',
      isPinned: true,
    });

    // The id is not written, but the caller's id wins in the returned object.
    expect(created.id).toBe('caller-id');
    expect(getOpLog()).toEqual([
      {
        op: 'add',
        path: A,
        data: {
          groupId: 'g1',
          title: 'New',
          isPinned: true,
          createdAt: {__ts: NOW},
          updatedAt: {__ts: NOW},
        },
      },
      pinnedQuery,
      {op: 'update', path: `${A}/p1`, data: {isPinned: false}},
    ]);
  });

  it('update reads the document, manages pins when newly pinned, then updates', async () => {
    seedPinned();
    seedDoc(`${A}/x`, {groupId: 'g1', isPinned: false, createdAt: at(500)});

    await AnnouncementModel.update('x', {title: 'Edited', isPinned: true});

    expect(getOpLog()).toEqual([
      {op: 'get', path: `${A}/x`},
      pinnedQuery,
      {op: 'update', path: `${A}/p1`, data: {isPinned: false}},
      {
        op: 'update',
        path: `${A}/x`,
        data: {title: 'Edited', isPinned: true, updatedAt: {__ts: NOW}},
      },
    ]);
  });

  it('update refuses a missing announcement without writing', async () => {
    await expect(
      AnnouncementModel.update('none', {title: 'x'}),
    ).rejects.toThrow('Announcement not found');
    expect(getOpLog()).toEqual([{op: 'get', path: `${A}/none`}]);
  });

  it('delete and deleteAnnouncement delete the document; a non-admin is refused', async () => {
    await AnnouncementModel.delete('a1');
    await AnnouncementModel.deleteAnnouncement('g1', 'a2');
    (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(false);
    await expect(
      AnnouncementModel.deleteAnnouncement('g1', 'a3'),
    ).rejects.toThrow('User does not have permission');

    expect(getOpLog()).toEqual([
      {op: 'delete', path: `${A}/a1`},
      {op: 'delete', path: `${A}/a2`},
    ]);
  });
});

describe('reads', () => {
  beforeEach(() => {
    seedDoc(`${A}/a1`, {groupId: 'g1', createdAt: at(1000), updatedAt: at(1)});
    seedDoc(`${A}/a2`, {
      groupId: 'g1',
      createdAt: at(2000),
      updatedAt: at(1),
      status: 'scheduled',
    });
  });

  it('getAnnouncementsForGroup orders newest first with the limit and hides scheduled ones', async () => {
    const visible = await AnnouncementModel.getAnnouncementsForGroup('g1');
    const all = await AnnouncementModel.getAnnouncementsForGroup('g1', true, 5);

    expect(visible.map(a => a.id)).toEqual(['a1']);
    expect(all.map(a => a.id)).toEqual(['a2', 'a1']);
    expect(getOpLog().map(e => e.constraints)).toEqual([
      [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'createdAt', 'desc'],
        ['limit', 20],
      ],
      [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'createdAt', 'desc'],
        ['limit', 5],
      ],
    ]);
  });

  it('getByGroup orders newest first without a limit', async () => {
    const list = await AnnouncementModel.getByGroup('g1');

    expect(list.map(a => a.id)).toEqual(['a2', 'a1']);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: A,
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
    ]);
  });
});

describe('markAsRead', () => {
  it('reads inside the transaction, then adds the reader and increments the count', async () => {
    seedDoc(`${A}/a1`, {readBy: ['u2'], readCount: 1});

    await AnnouncementModel.markAsRead('a1', 'u1');

    expect(getOpLog()).toEqual([
      {op: 'tx.get', path: `${A}/a1`},
      {
        op: 'tx.update',
        path: `${A}/a1`,
        data: {
          readBy: {__fv: 'arrayUnion', items: ['u1']},
          readCount: {__fv: 'increment', n: 1},
        },
      },
    ]);
    expect(readDoc(`${A}/a1`)).toEqual({readBy: ['u2', 'u1'], readCount: 2});
  });

  it('skips the count for a repeat reader and writes nothing for a missing announcement', async () => {
    seedDoc(`${A}/a1`, {readBy: ['u1'], readCount: 1});

    await AnnouncementModel.markAsRead('a1', 'u1');
    await AnnouncementModel.markAsRead('gone', 'u1');

    expect(getOpLog()).toEqual([
      {op: 'tx.get', path: `${A}/a1`},
      {
        op: 'tx.update',
        path: `${A}/a1`,
        data: {readBy: {__fv: 'arrayUnion', items: ['u1']}},
      },
      {op: 'tx.get', path: `${A}/gone`},
    ]);
  });
});
