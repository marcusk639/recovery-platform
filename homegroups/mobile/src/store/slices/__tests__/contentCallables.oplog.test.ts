/**
 * The content group's slice callables (announcement notifications, meeting
 * search) and the today's-instance listener in MeetingInstanceModel against
 * the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * these move to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../../../models/AnnouncementModel', () => ({
  AnnouncementModel: {createAnnouncement: jest.fn()},
}));
jest.mock('../../../services/activityTracker', () => ({
  trackActivity: jest.fn(),
}));
jest.mock('../../../models', () => ({MeetingModel: {}}));

import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {AnnouncementModel} from '../../../models/AnnouncementModel';
import {MeetingInstanceModel} from '../../../models/MeetingInstanceModel';
import {createAnnouncement} from '../announcementsSlice';
import {fetchMeetings} from '../meetingsSlice';

const NOW = new Date(2026, 2, 10, 15, 0, 0);
const run = (thunk: any, state: any = {}) =>
  thunk(jest.fn(), () => state, undefined);
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('createAnnouncement', () => {
  const input = {
    groupId: 'g1',
    title: 'T',
    content: 'C',
    userId: 'u1',
    memberId: 'm1',
  };

  beforeEach(() => {
    (AnnouncementModel.createAnnouncement as jest.Mock).mockResolvedValue({
      id: 'a1',
    });
  });

  it('calls sendAnnouncementNotification with the new announcement', async () => {
    const action = await run(createAnnouncement(input));

    expect(action.payload).toEqual({id: 'a1'});
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'sendAnnouncementNotification',
        data: {
          groupId: 'g1',
          announcementId: 'a1',
          title: 'T',
          body: 'C',
          authorId: 'u1',
        },
      },
    ]);
  });

  it('still fulfils when the notification callable fails', async () => {
    failNext('call', new Error('unavailable'), 'sendAnnouncementNotification');

    const action = await run(createAnnouncement(input));

    expect(action.meta.requestStatus).toBe('fulfilled');
    expect(console.warn).toHaveBeenCalled();
  });
});

describe('fetchMeetings', () => {
  const location = {lat: 1, lng: 2};

  it('calls findMeetings with the date, location and filters and ids the results', async () => {
    seedCall('findMeetings', [{id: 'mt1', name: 'A'}]);

    const action = await run(
      fetchMeetings({
        location: location as any,
        filters: {day: 'monday', type: 'AA'} as any,
        criteria: {name: 'x'} as any,
        groupId: 'g1',
      }),
    );

    expect(action.payload).toEqual({
      meetings: [{id: 'mt1', name: 'A'}],
      groupId: 'g1',
    });
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'findMeetings',
        data: {
          filters: {
            date: NOW.toISOString(),
            location,
            day: 'monday',
            type: 'AA',
          },
          criteria: {name: 'x'},
        },
      },
    ]);
  });

  it('falls back to the stored location, and refuses without one', async () => {
    seedCall('findMeetings', []);
    const stored = {meetings: {userLocation: location}};

    await run(fetchMeetings({}), stored);
    const refused = await run(fetchMeetings({}), {meetings: {}});

    expect(refused.payload).toBe('Location is required to find meetings');
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'findMeetings',
        data: {filters: {date: NOW.toISOString(), location}},
      },
    ]);
  });

  it('rejects a non-array response', async () => {
    seedCall('findMeetings', {not: 'an array'});

    const action = await run(fetchMeetings({location: location as any}));

    expect(action.payload).toBe(
      'Invalid response format from findMeetings function',
    );
  });
});

describe('MeetingInstanceModel.subscribeTodayInstanceForMeeting', () => {
  it("listens for today's instance of the meeting, limit 1", async () => {
    seedDoc('meetingInstances/i1', {
      meetingId: 'mt1',
      groupId: 'g1',
      scheduledAt: Timestamp.fromDate(NOW),
      attendeeCount: 4,
    });
    const onData = jest.fn();

    const unsubscribe = MeetingInstanceModel.subscribeTodayInstanceForMeeting(
      'g1',
      'mt1',
      onData,
      jest.fn(),
    );
    await flush();

    expect(onData).toHaveBeenCalledWith({
      id: 'i1',
      meetingId: 'mt1',
      groupId: 'g1',
      scheduledAt: NOW,
      attendeeCount: 4,
    });
    expect(getOpLog()).toEqual([
      {
        op: 'listen',
        path: 'meetingInstances',
        constraints: [
          ['where', 'meetingId', '==', 'mt1'],
          ['where', 'scheduledAt', '>=', new Date(2026, 2, 10)],
          [
            'where',
            'scheduledAt',
            '<=',
            new Date(2026, 2, 10, 23, 59, 59, 999),
          ],
          ['limit', 1],
        ],
      },
    ]);
    expect(typeof unsubscribe).toBe('function');
  });

  it('reports null for no instance and wraps listener errors', async () => {
    const onData = jest.fn();
    const onError = jest.fn();

    MeetingInstanceModel.subscribeTodayInstanceForMeeting(
      'g1',
      'mt1',
      onData,
      onError,
    );
    failNext('listen', 'boom' as any);
    MeetingInstanceModel.subscribeTodayInstanceForMeeting(
      'g1',
      'mt1',
      onData,
      onError,
    );
    await flush();

    expect(onData).toHaveBeenCalledTimes(1);
    expect(onData).toHaveBeenCalledWith(null);
    expect(onError).toHaveBeenCalledWith(new Error('boom'));
  });
});
