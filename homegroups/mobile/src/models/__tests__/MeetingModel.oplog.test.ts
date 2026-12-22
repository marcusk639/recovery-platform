/**
 * MeetingModel's meeting reads and writes and the findMeetings callable
 * against the normalized Firebase operation log: getById, createBatch, create,
 * update, findMeetings (with the favorites read) and isFavorite, including
 * the signed-out refusals.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d-2), written
 * on the namespaced code (instances from services/firebase/config). The
 * by-group reads and instance writes are in
 * MeetingModel.instances.oplog.test.ts.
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
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import {generateMeetingHash} from '../../utils/hashUtils';
import {Meeting} from '../../types';
import {MeetingModel} from '../MeetingModel';

const NOW = Date.UTC(2026, 11, 7, 18, 0, 0);
const EARLIER = Date.UTC(2026, 0, 2, 9, 30, 0);

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'],
  });
  resetOpLog();
  setCurrentUser(null);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('getById', () => {
  it('reads meetings/{id} and maps the document', async () => {
    seedDoc('meetings/m1', {
      meetingId: 'm1',
      name: 'Noon Group',
      type: 'open',
      day: 'monday',
      time: '12:00',
      groupId: 'g1',
      isOnline: true,
      onlineLink: 'https://example.test/z',
      verified: true,
      createdAt: Timestamp.fromMillis(EARLIER),
    });

    const meeting = await MeetingModel.getById('m1');

    expect(getOpLog()).toEqual([{op: 'get', path: 'meetings/m1'}]);
    expect(meeting).toMatchObject({
      id: 'm1',
      meetingId: 'm1',
      name: 'Noon Group',
      street: '',
      address: '',
      groupId: 'g1',
      online: true,
      link: 'https://example.test/z',
      verified: true,
      temporaryNotice: null,
      isCancelledTemporarily: false,
      createdAt: new Date(EARLIER),
    });
  });

  it('returns null for a missing meeting', async () => {
    await expect(MeetingModel.getById('nope')).resolves.toBeNull();
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetings/nope'}]);
  });
});

describe('createBatch', () => {
  it('sets each meeting at meetings/{hash} in one batch, then commits', async () => {
    const a = {name: 'A', day: 'monday', time: '07:00', street: '1 Main St'};
    const b = {
      name: 'B',
      day: 'friday',
      time: '19:30',
      city: 'Springfield',
      online: false,
      createdAt: new Date(EARLIER),
    };
    const hashA = generateMeetingHash(a as Meeting);
    const hashB = generateMeetingHash(b as Meeting);

    const meetings = await MeetingModel.createBatch([a, b]);

    expect(getOpLog()).toEqual([
      {op: 'batch.set', path: `meetings/${hashA}`, data: a},
      {
        op: 'batch.set',
        path: `meetings/${hashB}`,
        data: {
          name: 'B',
          day: 'friday',
          time: '19:30',
          city: 'Springfield',
          isOnline: false,
          createdAt: {__ts: EARLIER},
        },
      },
      {op: 'batch.commit', path: ''},
    ]);
    expect(meetings).toEqual([
      {...a, id: hashA},
      {...b, id: hashB},
    ]);
  });
});

describe('create', () => {
  it('refuses when signed out and writes nothing', async () => {
    await expect(MeetingModel.create({name: 'X'})).rejects.toThrow(
      'No authenticated user',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('adds to meetings as unverified, addedBy the user, then reads it back', async () => {
    setCurrentUser({uid: 'u1'});
    const input = {name: 'Eve', day: 'friday', time: '19:00', city: 'Oak'};

    const created = await MeetingModel.create(input);

    const log = getOpLog();
    expect(log[0]).toEqual({
      op: 'add',
      path: 'meetings',
      data: {
        ...input,
        verified: false,
        addedBy: 'u1',
        createdAt: {__ts: NOW},
        updatedAt: {__ts: NOW},
      },
    });
    expect(log.slice(1)).toEqual([{op: 'get', path: `meetings/${created.id}`}]);
    expect(created).toMatchObject({
      name: 'Eve',
      verified: false,
      addedBy: 'u1',
      createdAt: new Date(NOW),
    });
  });
});

describe('update', () => {
  it('refuses a missing meeting after one read', async () => {
    await expect(MeetingModel.update('m1', {name: 'X'})).rejects.toThrow(
      'Meeting not found',
    );
    expect(getOpLog()).toEqual([{op: 'get', path: 'meetings/m1'}]);
  });

  it('reads, updates the mapped fields with updatedAt now, and reads again', async () => {
    seedDoc('meetings/m1', {name: 'Old', day: 'monday', isOnline: false});

    const updated = await MeetingModel.update('m1', {
      name: 'New',
      online: true,
      link: 'https://example.test/m',
    });

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'meetings/m1'},
      {
        op: 'update',
        path: 'meetings/m1',
        data: {
          name: 'New',
          isOnline: true,
          onlineLink: 'https://example.test/m',
          updatedAt: {__ts: NOW},
        },
      },
      {op: 'get', path: 'meetings/m1'},
    ]);
    expect(updated).toMatchObject({
      id: 'm1',
      name: 'New',
      day: 'monday',
      online: true,
      updatedAt: new Date(NOW),
    });
  });
});

describe('findMeetings', () => {
  const input = {lat: 40.1, lng: -75.2, radius: 10} as any;
  const results = [
    {id: 'm1', name: 'A', address: '1 Main', location: 'Hall', isOnline: false},
    {id: 'm2', name: 'B', isOnline: true, onlineLink: 'https://example.test'},
  ];

  it('calls findMeetings with the input and marks the user favorites', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('users/u1', {favoriteMeetings: ['m2']});
    seedCall('findMeetings', results);

    const meetings = await MeetingModel.findMeetings(input);

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'findMeetings', data: input},
      {op: 'get', path: 'users/u1'},
    ]);
    expect(meetings).toEqual([
      expect.objectContaining({
        id: 'm1',
        street: '1 Main',
        locationName: 'Hall',
        online: false,
        isFavorite: false,
      }),
      expect.objectContaining({
        id: 'm2',
        street: '',
        online: true,
        link: 'https://example.test',
        isFavorite: true,
      }),
    ]);
  });

  it('skips the favorites read when signed out', async () => {
    seedCall('findMeetings', results);

    const meetings = await MeetingModel.findMeetings(input);

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'findMeetings', data: input},
    ]);
    expect(meetings.map(m => (m as any).isFavorite)).toEqual([false, false]);
  });

  it('rejects a non-array response', async () => {
    await expect(MeetingModel.findMeetings(input)).rejects.toThrow(
      'Invalid response from findMeetings function',
    );
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'findMeetings', data: input},
    ]);
  });
});

describe('isFavorite', () => {
  it('is false when signed out, with no read', async () => {
    await expect(MeetingModel.isFavorite('m1')).resolves.toBe(false);
    expect(getOpLog()).toEqual([]);
  });

  it('reads users/{uid} favoriteMeetings', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('users/u1', {favoriteMeetings: ['m1']});

    await expect(MeetingModel.isFavorite('m1')).resolves.toBe(true);
    await expect(MeetingModel.isFavorite('m9')).resolves.toBe(false);
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1'},
      {op: 'get', path: 'users/u1'},
    ]);
  });

  it('is false when the read fails', async () => {
    setCurrentUser({uid: 'u1'});
    failNext('get', new Error('unavailable'), 'users/u1');

    await expect(MeetingModel.isFavorite('m1')).resolves.toBe(false);
  });
});
