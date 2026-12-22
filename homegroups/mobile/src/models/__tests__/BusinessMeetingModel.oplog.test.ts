/**
 * BusinessMeetingModel (business meetings and their agenda subcollection)
 * against the normalized Firebase operation log: reads, the admin-gated
 * writes, the delete batch, and the auth/admin refusals (agenda items: the
 * .agenda suite).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * governance): written and passing on the namespaced API, and must pass
 * unchanged after the model moves to the modular API. GroupModel.isGroupAdmin
 * is mocked (GroupModel's own reads are pinned in its suites).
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

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {BusinessMeetingModel} from '../BusinessMeetingModel';
import {GroupModel} from '../GroupModel';

const TS = {__ts: expect.any(Number)};
const isGroupAdmin = GroupModel.isGroupAdmin as jest.Mock;

const meeting = (extra: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  date: Timestamp.fromMillis(1_700_000_000_000),
  startTime: '19:00',
  location: 'Hall',
  chair: 'Pat',
  secretary: 'Sam',
  status: 'scheduled',
  createdBy: 'u1',
  createdAt: Timestamp.now(),
  updatedAt: Timestamp.now(),
  ...extra,
});

const meetingRead = {op: 'get', path: 'business_meetings/m1'};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  isGroupAdmin.mockReset().mockResolvedValue(true);
  seedDoc('business_meetings/m1', meeting());
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reads', () => {
  it('getByGroup queries the group newest first, then each agenda', async () => {
    seedDoc('business_meetings/m1/agenda/a1', {title: 'Treasury', order: 1});

    const result = await BusinessMeetingModel.getByGroup('g1');

    expect(result.map(m => m.agenda.length)).toEqual([1]);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'business_meetings',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'date', 'desc'],
        ],
      },
      {
        op: 'getDocs',
        path: 'business_meetings/m1/agenda',
        constraints: [['orderBy', 'order', 'asc']],
      },
    ]);
  });

  it('getById reads the meeting, then its agenda; null when missing', async () => {
    expect((await BusinessMeetingModel.getById('m1'))?.id).toBe('m1');
    expect(await BusinessMeetingModel.getById('nope')).toBeNull();

    expect(getOpLog().map(e => [e.op, e.path])).toEqual([
      ['get', 'business_meetings/m1'],
      ['getDocs', 'business_meetings/m1/agenda'],
      ['get', 'business_meetings/nope'],
    ]);
  });
});

describe('create', () => {
  it('sets a scheduled meeting with a generated id, then reads it back', async () => {
    const created = await BusinessMeetingModel.create('g1', {
      date: new Date(1_700_000_000_000),
      startTime: '19:00',
      location: 'Hall',
      isOnline: false,
      chair: 'Pat',
      secretary: 'Sam',
    });

    expect(isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    const path = `business_meetings/${created.id}`;
    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path,
        data: {
          id: created.id,
          groupId: 'g1',
          date: {__ts: 1_700_000_000_000},
          startTime: '19:00',
          endTime: undefined,
          location: 'Hall',
          isOnline: false,
          onlineLink: undefined,
          chair: 'Pat',
          secretary: 'Sam',
          attendees: [],
          treasuryReportId: undefined,
          status: 'scheduled',
          createdAt: TS,
          updatedAt: TS,
          createdBy: 'u1',
        },
      },
      {op: 'get', path},
    ]);
  });

  it('refuses without a user or without admin rights, writing nothing', async () => {
    const data = {date: new Date(), startTime: '', location: ''} as any;
    setCurrentUser(null);
    await expect(BusinessMeetingModel.create('g1', data)).rejects.toThrow(
      'Authentication required.',
    );
    setCurrentUser({uid: 'u1'});
    isGroupAdmin.mockResolvedValue(false);
    await expect(BusinessMeetingModel.create('g1', data)).rejects.toThrow(
      'permission',
    );
    expect(getOpLog()).toEqual([]);
  });
});

describe('meeting updates', () => {
  it('update reads, checks admin on the stored group, then updates', async () => {
    await BusinessMeetingModel.update('m1', {
      status: 'completed',
      date: new Date(1_700_000_000_000),
    } as any);

    expect(isGroupAdmin).toHaveBeenCalledWith('g1', 'u1');
    expect(getOpLog()).toEqual([
      meetingRead,
      {
        op: 'update',
        path: 'business_meetings/m1',
        data: {
          status: 'completed',
          date: {__ts: 1_700_000_000_000},
          updatedAt: TS,
        },
      },
    ]);
  });

  it('updateStatus, updateAttendees and updateMinutes update the meeting', async () => {
    await BusinessMeetingModel.updateStatus('m1', 'in_progress');
    await BusinessMeetingModel.updateAttendees('m1', ['u1', 'u2']);
    await BusinessMeetingModel.updateMinutes('m1', 'Read the traditions');

    expect(getOpLog()).toEqual([
      meetingRead,
      {
        op: 'update',
        path: 'business_meetings/m1',
        data: {status: 'in_progress', updatedAt: TS},
      },
      meetingRead,
      {
        op: 'update',
        path: 'business_meetings/m1',
        data: {attendees: ['u1', 'u2'], updatedAt: TS},
      },
      meetingRead,
      {
        op: 'update',
        path: 'business_meetings/m1',
        data: {minutes: 'Read the traditions', updatedAt: TS},
      },
    ]);
  });

  it('refuses a missing meeting and a non-admin after the read', async () => {
    await expect(
      BusinessMeetingModel.updateMinutes('nope', 'x'),
    ).rejects.toThrow('Business meeting not found');
    isGroupAdmin.mockResolvedValue(false);
    await expect(
      BusinessMeetingModel.updateAttendees('m1', []),
    ).rejects.toThrow('permission');

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'business_meetings/nope'},
      meetingRead,
    ]);
  });

  it('delete batches every agenda item, then the meeting', async () => {
    seedDoc('business_meetings/m1/agenda/a1', {order: 1});
    seedDoc('business_meetings/m1/agenda/a2', {order: 2});

    await BusinessMeetingModel.delete('m1');

    expect(getOpLog()).toEqual([
      meetingRead,
      {op: 'getDocs', path: 'business_meetings/m1/agenda', constraints: []},
      {op: 'batch.delete', path: 'business_meetings/m1/agenda/a1'},
      {op: 'batch.delete', path: 'business_meetings/m1/agenda/a2'},
      {op: 'batch.delete', path: 'business_meetings/m1'},
      {op: 'batch.commit', path: ''},
    ]);
  });
});
