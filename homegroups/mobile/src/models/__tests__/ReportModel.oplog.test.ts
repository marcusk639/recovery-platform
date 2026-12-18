/**
 * ReportModel's user bans and content reports against the normalized
 * Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles — bans live in ReportModel): written and passing on
 * the namespaced API, and must pass unchanged after the model moves to the
 * modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {ReportModel} from '../ReportModel';

const TS = {__ts: expect.any(Number)};
const byGroupNewest = [
  ['where', 'groupId', '==', 'g1'],
  ['orderBy', 'createdAt', 'desc'],
];

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'a1', displayName: 'Admin A'});
});

describe('bans', () => {
  it('createUserBan sets a new active ban with an expiry', async () => {
    const ban = await ReportModel.createUserBan({
      userId: 'u1',
      userName: 'Pat',
      groupId: 'g1',
      reason: 'spam',
      durationDays: 7,
    } as any);

    const [entry] = getOpLog();
    expect(entry.op).toBe('set');
    expect(entry.path).toBe(`user_bans/${ban.id}`);
    expect(entry.data).toEqual({
      id: ban.id,
      userId: 'u1',
      userName: 'Pat',
      groupId: 'g1',
      bannedBy: 'a1',
      bannedByName: 'Admin A',
      reason: 'spam',
      bannedAt: TS,
      expiresAt: TS,
      isActive: true,
    });
  });

  it('isUserBanned checks platform bans, then group bans', async () => {
    seedDoc('user_bans/b1', {
      userId: 'u1',
      groupId: 'g1',
      isActive: true,
      bannedAt: Timestamp.now(),
    });

    expect((await ReportModel.isUserBanned('u1', 'g1')).isBanned).toBe(true);
    expect(getOpLog().map(e => e.constraints)).toEqual([
      [
        ['where', 'userId', '==', 'u1'],
        ['where', 'isActive', '==', true],
        ['where', 'groupId', '==', null],
        ['limit', 1],
      ],
      [
        ['where', 'userId', '==', 'u1'],
        ['where', 'groupId', '==', 'g1'],
        ['where', 'isActive', '==', true],
        ['limit', 1],
      ],
    ]);
  });

  it('ban queries filter and order by bannedAt', async () => {
    await ReportModel.getUserBans('u1');
    await ReportModel.getGroupBans('g1');
    await ReportModel.getActiveGroupBans('g1');
    await ReportModel.getBanById('b9');

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'user_bans',
        constraints: [
          ['where', 'userId', '==', 'u1'],
          ['orderBy', 'bannedAt', 'desc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'user_bans',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'bannedAt', 'desc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'user_bans',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'isActive', '==', true],
          ['orderBy', 'bannedAt', 'desc'],
        ],
      },
      {op: 'get', path: 'user_bans/b9'},
    ]);
  });

  it('revokeBan deactivates the ban with the revoker', async () => {
    seedDoc('user_bans/b1', {isActive: true});

    await ReportModel.revokeBan('b1');

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'user_bans/b1',
        data: {
          isActive: false,
          revokedAt: TS,
          revokedBy: 'a1',
          revokedByName: 'Admin A',
        },
      },
    ]);
  });

  it('refuses writes when signed out', async () => {
    setCurrentUser(null);

    await expect(ReportModel.revokeBan('b1')).rejects.toThrow(
      'User not authenticated',
    );
    await expect(ReportModel.createUserBan({} as any)).rejects.toThrow(
      'User not authenticated',
    );
    expect(getOpLog()).toEqual([]);
  });
});

describe('reports', () => {
  it('createReport sets a pending report without undefined fields', async () => {
    const report = await ReportModel.createReport({
      reportedUserId: 'u1',
      reportedUserName: 'Pat',
      groupId: 'g1',
      contentType: 'chat_message',
      contentId: 'c1',
      reason: 'harassment',
    } as any);

    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: `reports/${report.id}`,
        data: {
          id: report.id,
          reporterId: 'a1',
          reporterName: 'Admin A',
          reportedUserId: 'u1',
          reportedUserName: 'Pat',
          groupId: 'g1',
          contentType: 'chat_message',
          contentId: 'c1',
          reason: 'harassment',
          status: 'pending',
          createdAt: TS,
        },
      },
    ]);
  });

  it('report queries and the status update', async () => {
    seedDoc('reports/r1', {status: 'pending', createdAt: Timestamp.now()});

    await ReportModel.getReportsByGroup('g1');
    await ReportModel.getAllPendingReports();
    await ReportModel.getUserReports('u1');
    await ReportModel.getPendingReportCount('g1');
    await ReportModel.getReportById('r1');
    await ReportModel.updateReportStatus(
      'r1',
      'resolved' as any,
      'warn' as any,
    );

    expect(getOpLog()).toEqual([
      {op: 'getDocs', path: 'reports', constraints: byGroupNewest},
      {
        op: 'getDocs',
        path: 'reports',
        constraints: [
          ['where', 'status', '==', 'pending'],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'reports',
        constraints: [
          ['where', 'reportedUserId', '==', 'u1'],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'reports',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'status', '==', 'pending'],
        ],
      },
      {op: 'get', path: 'reports/r1'},
      {
        op: 'update',
        path: 'reports/r1',
        data: {
          status: 'resolved',
          reviewedBy: 'a1',
          reviewedByName: 'Admin A',
          reviewedAt: TS,
          action: 'warn',
        },
      },
    ]);
  });

  it('listenForGroupReports listens and unsubscribes', async () => {
    const callback = jest.fn();
    const unsubscribe = ReportModel.listenForGroupReports('g1', callback);
    await Promise.resolve();

    expect(getOpLog()).toEqual([
      {op: 'listen', path: 'reports', constraints: byGroupNewest},
    ]);
    expect(callback).toHaveBeenCalledWith([]);
    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
  });
});
