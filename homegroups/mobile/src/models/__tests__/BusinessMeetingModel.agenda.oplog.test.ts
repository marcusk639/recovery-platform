/**
 * BusinessMeetingModel's agenda subcollection against the normalized Firebase
 * operation log: add, update, remove and the reorder batch, each followed by
 * the meeting's updatedAt touch, and the admin refusal.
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
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {BusinessMeetingModel} from '../BusinessMeetingModel';
import {GroupModel} from '../GroupModel';

const TS = {__ts: expect.any(Number)};
const isGroupAdmin = GroupModel.isGroupAdmin as jest.Mock;

const meetingRead = {op: 'get', path: 'business_meetings/m1'};
const touchMeeting = {
  op: 'update',
  path: 'business_meetings/m1',
  data: {updatedAt: TS},
};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  isGroupAdmin.mockReset().mockResolvedValue(true);
  seedDoc('business_meetings/m1', {groupId: 'g1'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('agenda items', () => {
  it('addAgendaItem sets a pending item, then touches the meeting', async () => {
    const item = await BusinessMeetingModel.addAgendaItem('m1', {
      title: 'Treasury',
      description: 'Report',
      presenter: 'Sam',
      type: 'report',
      timeAllotted: 5,
      order: 1,
    } as any);

    expect(getOpLog()).toEqual([
      meetingRead,
      {
        op: 'set',
        path: `business_meetings/m1/agenda/${item.id}`,
        data: {
          id: item.id,
          title: 'Treasury',
          description: 'Report',
          presenter: 'Sam',
          type: 'report',
          timeAllotted: 5,
          order: 1,
          status: 'pending',
          notes: undefined,
        },
      },
      touchMeeting,
    ]);
  });

  it('updateAgendaItem and removeAgendaItem write the item, then touch the meeting', async () => {
    seedDoc('business_meetings/m1/agenda/a1', {order: 1});

    await BusinessMeetingModel.updateAgendaItem('m1', 'a1', {
      id: 'ignored',
      status: 'completed',
    } as any);
    await BusinessMeetingModel.removeAgendaItem('m1', 'a1');

    expect(getOpLog()).toEqual([
      meetingRead,
      {
        op: 'update',
        path: 'business_meetings/m1/agenda/a1',
        data: {status: 'completed'},
      },
      touchMeeting,
      meetingRead,
      {op: 'delete', path: 'business_meetings/m1/agenda/a1'},
      touchMeeting,
    ]);
  });

  it('reorderAgendaItems batches each order, then the meeting touch', async () => {
    seedDoc('business_meetings/m1/agenda/a1', {order: 1});
    seedDoc('business_meetings/m1/agenda/a2', {order: 2});

    await BusinessMeetingModel.reorderAgendaItems('m1', [
      {id: 'a2', order: 1},
      {id: 'a1', order: 2},
    ]);

    expect(getOpLog()).toEqual([
      meetingRead,
      {
        op: 'batch.update',
        path: 'business_meetings/m1/agenda/a2',
        data: {order: 1},
      },
      {
        op: 'batch.update',
        path: 'business_meetings/m1/agenda/a1',
        data: {order: 2},
      },
      {op: 'batch.update', path: 'business_meetings/m1', data: {updatedAt: TS}},
      {op: 'batch.commit', path: ''},
    ]);
  });

  it('agenda writes refuse a non-admin after the meeting read', async () => {
    isGroupAdmin.mockResolvedValue(false);
    await expect(
      BusinessMeetingModel.removeAgendaItem('m1', 'a1'),
    ).rejects.toThrow('permission');
    expect(getOpLog()).toEqual([meetingRead]);
  });
});
