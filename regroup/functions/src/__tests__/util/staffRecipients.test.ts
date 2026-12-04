// src/__tests__/util/staffRecipients.test.ts
jest.mock('../../util/houseRoleStore', () => ({ staffUids: jest.fn() }));

import { staffUids } from '../../util/houseRoleStore';
import { houseOwnerRecipients, houseStaffRecipients } from '../../util/staffRecipients';

const mockStaffUids = staffUids as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('houseStaffRecipients', () => {
  it('returns the role-record staff plus superAdminId, each once', async () => {
    mockStaffUids.mockResolvedValue(['owner-uid', 'manager-uid']);

    const uids = await houseStaffRecipients('h1', { superAdminId: 'owner-uid' }, { peerLeaders: false });

    expect(uids.sort()).toEqual(['manager-uid', 'owner-uid']);
    expect(mockStaffUids).toHaveBeenCalledWith('h1', { peerLeaders: false });
  });

  it('passes the peer-leader choice through to the records', async () => {
    mockStaffUids.mockResolvedValue([]);

    await houseStaffRecipients('h1', {}, { peerLeaders: true });

    expect(mockStaffUids).toHaveBeenCalledWith('h1', { peerLeaders: true });
  });

  it('ignores the house admin-record id fields and a non-string superAdminId', async () => {
    mockStaffUids.mockResolvedValue(['manager-uid']);
    const house = { superAdminId: 42, adminIds: ['admins-rec-1'], superAdminIds: ['admins-rec-1'] };

    expect(await houseStaffRecipients('h1', house, { peerLeaders: false })).toEqual(['manager-uid']);
  });

  it('returns nobody for a house with no records and no superAdminId', async () => {
    mockStaffUids.mockResolvedValue([]);

    expect(await houseStaffRecipients('h1', undefined, { peerLeaders: false })).toEqual([]);
  });
});

describe('houseOwnerRecipients', () => {
  it('returns the owner-tier records plus superAdminId, each once, never managers', async () => {
    mockStaffUids.mockResolvedValue(['owner-uid', 'coowner-uid']);

    const uids = await houseOwnerRecipients('h1', { superAdminId: 'owner-uid' });

    expect(uids.sort()).toEqual(['coowner-uid', 'owner-uid']);
    expect(mockStaffUids).toHaveBeenCalledWith('h1', { peerLeaders: false, managers: false });
  });

  it('falls back to superAdminId alone, and ignores a non-string one', async () => {
    mockStaffUids.mockResolvedValue([]);
    expect(await houseOwnerRecipients('h1', { superAdminId: 'owner-uid' })).toEqual(['owner-uid']);
    expect(await houseOwnerRecipients('h1', { superAdminId: 7 })).toEqual([]);
  });
});
