/**
 * MemberModel against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 1). This file
 * stays byte-identical until the modular Firebase migration is done (Task 7):
 * the same calls must produce the same log on both API shapes.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {MemberModel} from '../MemberModel';

const SERVER_TS = {__fv: 'serverTimestamp'};
const user = {
  id: 'u1',
  displayName: 'Pat',
  email: 'pat@example.test',
  privacySettings: {showRecoveryDate: true, showPhoneNumber: false},
} as any;

beforeEach(() => {
  resetOpLog();
});

describe('addMember', () => {
  beforeEach(() => {
    seedDoc('groups/g1', {memberCount: 2});
    seedDoc('users/u1', {homeGroups: []});
  });

  it('writes the member, bumps the count and links the group to the user', async () => {
    await MemberModel.addMember('g1', 'u1', user);

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['getDocs', 'members'],
      ['set', 'members/g1_u1'],
      ['update', 'groups/g1'],
      ['update', 'users/u1'],
    ]);
    expect(log[0].constraints).toEqual([
      ['where', 'groupId', '==', 'g1'],
      ['where', 'userId', '==', 'u1'],
    ]);
    // toFirestore stores the name as displayName and never stores the email.
    expect(log[1].data).toEqual({
      groupId: 'g1',
      userId: 'u1',
      displayName: 'Pat',
      isAdmin: false,
      isTreasurer: false,
      roles: ['member'],
      showSobrietyDate: true,
      showPhoneNumber: false,
      joinedAt: {__ts: expect.any(Number)},
    });
    expect(log[2].data).toEqual({
      memberCount: {__fv: 'increment', n: 1},
      updatedAt: SERVER_TS,
    });
    expect(log[3].data).toEqual({
      homeGroups: {__fv: 'arrayUnion', items: ['g1']},
      updatedAt: SERVER_TS,
    });
  });

  it('gives a new admin the admin and member roles', async () => {
    await MemberModel.addMember('g1', 'u1', user, true);

    expect(getOpLog()[1].data).toMatchObject({
      isAdmin: true,
      roles: ['admin', 'member'],
    });
  });

  it('does nothing beyond the lookup when the user is already a member', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1'});

    await MemberModel.addMember('g1', 'u1', user);

    expect(getOpLog().map(e => e.op)).toEqual(['getDocs']);
  });
});

describe('removeMember', () => {
  it('removes a non-admin member, decrements the count and unlinks the group', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: false});
    seedDoc('groups/g1', {admins: ['u9'], memberCount: 3});
    seedDoc('users/u1', {homeGroups: ['g1']});

    await MemberModel.removeMember('g1', 'u1');

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'members/g1_u1'],
      ['delete', 'members/g1_u1'],
      ['update', 'groups/g1'],
      ['update', 'users/u1'],
    ]);
    expect(log[2].data).toEqual({
      memberCount: {__fv: 'increment', n: -1},
      updatedAt: SERVER_TS,
    });
    expect(log[3].data).toEqual({
      homeGroups: {__fv: 'arrayRemove', items: ['g1']},
      updatedAt: SERVER_TS,
    });
    expect(readDoc('members/g1_u1')).toBeUndefined();
  });

  it('refuses to remove the last admin and writes nothing', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: true});
    seedDoc('groups/g1', {admins: ['u1']});

    await expect(MemberModel.removeMember('g1', 'u1')).rejects.toThrow(
      'Cannot remove the last admin from a group',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'get']);
  });
});

describe('makeAdmin / removeAdmin', () => {
  it('adds the user to the group admins and the admin role to the member', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: false});
    seedDoc('groups/g1', {admins: ['u9']});

    await MemberModel.makeAdmin('g1', 'u1');

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'members/g1_u1'],
      ['get', 'groups/g1'],
      ['update', 'groups/g1'],
      ['update', 'members/g1_u1'],
    ]);
    expect(log[2].data).toEqual({
      admins: {__fv: 'arrayUnion', items: ['u1']},
      updatedAt: SERVER_TS,
    });
    expect(log[3].data).toEqual({
      isAdmin: true,
      roles: {__fv: 'arrayUnion', items: ['admin']},
    });
  });

  it('writes nothing when the user is already an admin', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: true});
    seedDoc('groups/g1', {admins: ['u1']});

    await MemberModel.makeAdmin('g1', 'u1');

    expect(getOpLog().map(e => e.op)).toEqual(['get', 'get']);
  });

  it('removes the admin role and keeps at least one admin', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: true});
    seedDoc('groups/g1', {admins: ['u1', 'u2']});

    await MemberModel.removeAdmin('g1', 'u1');

    const log = getOpLog();
    expect(log.slice(2)).toEqual([
      {
        op: 'update',
        path: 'groups/g1',
        data: {
          admins: {__fv: 'arrayRemove', items: ['u1']},
          updatedAt: SERVER_TS,
        },
      },
      {
        op: 'update',
        path: 'members/g1_u1',
        data: {isAdmin: false, roles: {__fv: 'arrayRemove', items: ['admin']}},
      },
    ]);
  });

  it('refuses to remove the last admin', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', isAdmin: true});
    seedDoc('groups/g1', {admins: ['u1']});

    await expect(MemberModel.removeAdmin('g1', 'u1')).rejects.toThrow(
      'Cannot remove the last admin from a group',
    );
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'get']);
  });
});

describe('updateTreasurerStatus', () => {
  it('grants and revokes the treasurer role on the member', async () => {
    seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1'});

    await MemberModel.updateTreasurerStatus('g1', 'u1', true);
    await MemberModel.updateTreasurerStatus('g1', 'u1', false);

    expect(getOpLog().filter(e => e.op === 'update')).toEqual([
      {
        op: 'update',
        path: 'members/g1_u1',
        data: {
          isTreasurer: true,
          roles: {__fv: 'arrayUnion', items: ['treasurer']},
        },
      },
      {
        op: 'update',
        path: 'members/g1_u1',
        data: {
          isTreasurer: false,
          roles: {__fv: 'arrayRemove', items: ['treasurer']},
        },
      },
    ]);
  });
});
