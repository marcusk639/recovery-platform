/**
 * MeetingModel's by-group reads and meeting-instance admin writes against the
 * normalized Firebase operation log: getMeetingsByGroupId's and
 * getUpcomingInstancesByGroupId's queries,
 * updateInstanceChairperson and updateInstance (override tracking), with every
 * refusal: missing instance, signed out, not a group admin.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d-2), written
 * on the namespaced code. GroupModel.isGroupAdmin is mocked (pinned in 7b's
 * GroupModel suites); the admin check is asserted by call.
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
jest.mock('../GroupModel', () => ({GroupModel: {isGroupAdmin: jest.fn()}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {GroupModel} from '../GroupModel';
import {MeetingModel} from '../MeetingModel';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 18, 0, 0);
const isGroupAdmin = GroupModel.isGroupAdmin as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'],
  });
  resetOpLog();
  setCurrentUser(null);
  isGroupAdmin.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('getMeetingsByGroupId', () => {
  it('queries meetings where groupId == id', async () => {
    seedDoc('meetings/m1', {name: 'A', groupId: 'g1'});
    seedDoc('meetings/m2', {name: 'B', groupId: 'g2'});

    const meetings = await MeetingModel.getMeetingsByGroupId('g1');

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'meetings',
        constraints: [['where', 'groupId', '==', 'g1']],
      },
    ]);
    expect(meetings.map(m => [m.id, m.name])).toEqual([['m1', 'A']]);
  });
});

describe('getUpcomingInstancesByGroupId', () => {
  const seedInstance = (id: string, groupId: string, at: number) =>
    seedDoc(`meetingInstances/${id}`, {
      meetingId: 'm1',
      groupId,
      name: 'Noon',
      scheduledAt: Timestamp.fromMillis(at),
      templateUpdatedAt: Timestamp.fromMillis(NOW - DAY),
      isOnline: false,
    });

  it('queries the next 30 days of the group, ordered, limit 50 by default', async () => {
    seedInstance('i2', 'g1', NOW + 2 * DAY);
    seedInstance('i1', 'g1', NOW + DAY);
    seedInstance('i3', 'g2', NOW + DAY);
    seedInstance('i4', 'g1', NOW + 40 * DAY);

    const instances = await MeetingModel.getUpcomingInstancesByGroupId('g1');

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'meetingInstances',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'scheduledAt', '>=', {__ts: NOW}],
          ['where', 'scheduledAt', '<=', {__ts: NOW + 30 * DAY}],
          ['orderBy', 'scheduledAt', 'asc'],
          ['limit', 50],
        ],
      },
    ]);
    expect(instances.map(i => i.id)).toEqual(['i1', 'i2']);
    expect(instances[0]).toMatchObject({
      id: 'i1',
      instanceId: 'i1',
      meetingId: 'm1',
      groupId: 'g1',
      scheduledAt: new Date(NOW + DAY),
      templateUpdatedAt: new Date(NOW - DAY),
      link: null,
      isCancelled: false,
      verified: false,
    });
  });

  it('passes a custom limit', async () => {
    await MeetingModel.getUpcomingInstancesByGroupId('g1', 5);

    expect(getOpLog()[0].constraints?.[4]).toEqual(['limit', 5]);
  });
});

describe('updateInstanceChairperson', () => {
  const FAILED = 'Failed to update meeting chairperson.';

  it('refuses a missing instance', async () => {
    await expect(
      MeetingModel.updateInstanceChairperson('i1', 'u2', 'Sam'),
    ).rejects.toThrow(FAILED);
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
    expect(isGroupAdmin).not.toHaveBeenCalled();
  });

  it('refuses when signed out, without the admin check', async () => {
    seedDoc('meetingInstances/i1', {groupId: 'g1'});

    await expect(
      MeetingModel.updateInstanceChairperson('i1', 'u2', 'Sam'),
    ).rejects.toThrow(FAILED);
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
    expect(isGroupAdmin).not.toHaveBeenCalled();
  });

  it('refuses a non-admin of the instance group', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('meetingInstances/i1', {groupId: 'g1'});
    isGroupAdmin.mockResolvedValue(false);

    await expect(
      MeetingModel.updateInstanceChairperson('i1', 'u2', 'Sam'),
    ).rejects.toThrow(FAILED);
    expect(isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
  });

  it('sets chairpersonId and chairpersonName for an admin', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('meetingInstances/i1', {groupId: 'g1'});
    isGroupAdmin.mockResolvedValue(true);

    await MeetingModel.updateInstanceChairperson('i1', 'u2', 'Sam');
    await MeetingModel.updateInstanceChairperson('i1', null, null);

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'meetingInstances/i1'},
      {
        op: 'update',
        path: 'meetingInstances/i1',
        data: {chairpersonId: 'u2', chairpersonName: 'Sam'},
      },
      {op: 'get', path: 'meetingInstances/i1'},
      {
        op: 'update',
        path: 'meetingInstances/i1',
        data: {chairpersonId: null, chairpersonName: null},
      },
    ]);
  });
});

describe('updateInstance', () => {
  const DENIED =
    'Permission denied: Only group admins can modify meeting instances.';

  it('refuses a missing instance', async () => {
    await expect(
      MeetingModel.updateInstance('i1', {isCancelled: true}),
    ).rejects.toThrow('Meeting instance not found.');
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
  });

  it('refuses when signed out, without the admin check', async () => {
    seedDoc('meetingInstances/i1', {groupId: 'g1'});

    await expect(
      MeetingModel.updateInstance('i1', {isCancelled: true}),
    ).rejects.toThrow(DENIED);
    expect(isGroupAdmin).not.toHaveBeenCalled();
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
  });

  it('refuses a non-admin of the instance group', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('meetingInstances/i1', {groupId: 'g1'});
    isGroupAdmin.mockResolvedValue(false);

    await expect(
      MeetingModel.updateInstance('i1', {isCancelled: true}),
    ).rejects.toThrow(DENIED);
    expect(isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetingInstances/i1'}]);
  });

  it('writes the fields, merges overriddenFields and stamps instanceModifiedAt', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('meetingInstances/i1', {
      groupId: 'g1',
      overriddenFields: {city: true},
    });
    isGroupAdmin.mockResolvedValue(true);
    const at = NOW + 3 * DAY;

    await MeetingModel.updateInstance('i1', {
      scheduledAt: new Date(at),
      address: '2 Elm St',
      lat: 40.5,
      isOnline: true,
      link: null,
      onlineNotes: 'Door code at the desk',
      isCancelled: false,
      instanceNotice: null,
      isPublic: true,
    });

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'meetingInstances/i1'},
      {
        op: 'update',
        path: 'meetingInstances/i1',
        data: {
          scheduledAt: {__ts: at},
          address: '2 Elm St',
          lat: 40.5,
          isOnline: true,
          link: null,
          onlineNotes: 'Door code at the desk',
          isCancelled: false,
          instanceNotice: null,
          isPublic: true,
          overriddenFields: {
            city: true,
            scheduledAt: true,
            address: true,
            lat: true,
            isOnline: true,
            link: true,
            onlineNotes: true,
          },
          instanceModifiedAt: {__ts: NOW},
        },
      },
    ]);
  });

  it('writes only the override map and stamp for an empty update', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('meetingInstances/i1', {groupId: 'g1'});
    isGroupAdmin.mockResolvedValue(true);

    await MeetingModel.updateInstance('i1', {});

    expect(getOpLog()[1]).toEqual({
      op: 'update',
      path: 'meetingInstances/i1',
      data: {overriddenFields: {}, instanceModifiedAt: {__ts: NOW}},
    });
  });
});
