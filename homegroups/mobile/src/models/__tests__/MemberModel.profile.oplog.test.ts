/**
 * MemberModel's member queries, position and visibility updates and the
 * cross-membership profile batches against the normalized Firebase operation
 * log (join, leave and role grants are in MemberModel.oplog).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after MemberModel moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);

import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {MemberModel} from '../MemberModel';

const SERVER_TS = {__fv: 'serverTimestamp'};
const byUser = [['where', 'userId', '==', 'u1']];

beforeEach(() => {
  resetOpLog();
  seedDoc('members/g1_u1', {groupId: 'g1', userId: 'u1', displayName: 'Pat'});
  seedDoc('members/g2_u1', {groupId: 'g2', userId: 'u1', displayName: 'Pat'});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('queries', () => {
  it('getGroupMembers filters by group', async () => {
    expect(await MemberModel.getGroupMembers('g1')).toHaveLength(1);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'members',
        constraints: [['where', 'groupId', '==', 'g1']],
      },
    ]);
  });

  it('getMemberByUserId takes the first membership', async () => {
    expect((await MemberModel.getMemberByUserId('u1'))?.groupId).toBe('g1');
    expect(getOpLog()[0].constraints).toEqual([...byUser, ['limit', 1]]);
  });

  it('isGroupMember filters by group and user with a limit of one', async () => {
    expect(await MemberModel.isGroupMember('g2', 'u1')).toBe(true);
    expect(getOpLog()[0].constraints).toEqual([
      ['where', 'groupId', '==', 'g2'],
      ['where', 'userId', '==', 'u1'],
      ['limit', 1],
    ]);
  });

  it('getUserGroups, getUserMemberships and getAllUserMemberDocuments filter by user', async () => {
    expect(await MemberModel.getUserGroups('u1')).toEqual(['g1', 'g2']);
    expect(await MemberModel.getUserMemberships('u1')).toHaveLength(2);
    expect(await MemberModel.getAllUserMemberDocuments('u1')).toHaveLength(2);
    expect(getOpLog()).toEqual(
      Array(3).fill({op: 'getDocs', path: 'members', constraints: byUser}),
    );
  });
});

describe('single-member updates', () => {
  it('position, sobriety-date and phone visibility each check, then update', async () => {
    await MemberModel.updateMemberPosition('g1', 'u1', 'GSR');
    await MemberModel.updateSobrietyDateVisibility('g1', 'u1', true);
    await MemberModel.updatePhoneNumberVisibility('g1', 'u1', false);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'members/g1_u1'},
      {op: 'update', path: 'members/g1_u1', data: {position: 'GSR'}},
      {op: 'get', path: 'members/g1_u1'},
      {op: 'update', path: 'members/g1_u1', data: {showSobrietyDate: true}},
      {op: 'get', path: 'members/g1_u1'},
      {op: 'update', path: 'members/g1_u1', data: {showPhoneNumber: false}},
    ]);
  });

  it('refuses a missing member and writes nothing', async () => {
    await expect(
      MemberModel.updateMemberPosition('g9', 'u1', 'GSR'),
    ).rejects.toThrow('Member not found in this group');
    expect(getOpLog()).toEqual([{op: 'get', path: 'members/g9_u1'}]);
  });
});

describe('cross-membership batches', () => {
  it('updateUserAcrossMemberships writes one batch of the same update', async () => {
    await MemberModel.updateUserAcrossMemberships('u1', {
      displayName: 'P',
      sobrietyDate: null,
      showPhoneNumber: true,
    });

    const data = {
      displayName: 'P',
      sobrietyDate: null,
      showPhoneNumber: true,
      updatedAt: SERVER_TS,
    };
    expect(getOpLog()).toEqual([
      {op: 'getDocs', path: 'members', constraints: byUser},
      {op: 'batch.update', path: 'members/g1_u1', data},
      {op: 'batch.update', path: 'members/g2_u1', data},
      {op: 'batch.commit', path: ''},
    ]);
  });

  it('updateUserAcrossMemberships converts a sobriety date to a Timestamp', async () => {
    await MemberModel.updateUserAcrossMemberships('u1', {
      sobrietyDate: '2020-01-02T00:00:00.000Z',
    });

    expect(getOpLog()[1].data).toEqual({
      sobrietyDate: {__ts: Date.parse('2020-01-02T00:00:00.000Z')},
      updatedAt: SERVER_TS,
    });
  });

  it('updateUserAcrossMemberships writes nothing with no fields', async () => {
    await MemberModel.updateUserAcrossMemberships('u1', {});

    expect(getOpLog().map(e => e.op)).toEqual(['getDocs']);
  });

  it('updateUserPhotoURL batches the photo onto every membership', async () => {
    await MemberModel.updateUserPhotoURL('u1', null);

    const data = {photoUrl: null, updatedAt: SERVER_TS};
    expect(getOpLog()).toEqual([
      {op: 'getDocs', path: 'members', constraints: byUser},
      {op: 'batch.update', path: 'members/g1_u1', data},
      {op: 'batch.update', path: 'members/g2_u1', data},
      {op: 'batch.commit', path: ''},
    ]);
  });
});
