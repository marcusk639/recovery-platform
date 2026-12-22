/**
 * engagementSlice (gratitude journal + check-in streak) against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  fetchPastGratitudeEntries,
  fetchStreak,
  fetchTodayGratitude,
  recordCheckIn,
  saveGratitudeEntry,
} from '../engagementSlice';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const TODAY = '2026-03-10';

const run = (thunk: any, state: any = {}) =>
  thunk(jest.fn(), () => state, undefined);

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'queueMicrotask',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  });
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
});

describe('signed out', () => {
  it.each([
    ['fetchTodayGratitude', () => fetchTodayGratitude()],
    ['fetchPastGratitudeEntries', () => fetchPastGratitudeEntries(5)],
    ['saveGratitudeEntry', () => saveGratitudeEntry(['a'])],
    ['fetchStreak', () => fetchStreak()],
    ['recordCheckIn', () => recordCheckIn()],
  ])('%s refuses without touching Firestore', async (_name, make) => {
    setCurrentUser(null);

    const action = await run(make());

    expect(action.meta.requestStatus).toBe('rejected');
    expect(action.payload).toBe('Not authenticated');
    expect(getOpLog()).toEqual([]);
  });
});

describe('gratitude journal', () => {
  it("fetchTodayGratitude reads today's entry under the user", async () => {
    seedDoc(`users/u1/gratitudeEntries/${TODAY}`, {
      entries: ['coffee'],
      createdAt: Timestamp.fromMillis(5000),
    });

    const action = await run(fetchTodayGratitude());

    expect(action.payload).toEqual({
      date: TODAY,
      entries: ['coffee'],
      createdAt: 5000,
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: `users/u1/gratitudeEntries/${TODAY}`},
    ]);
  });

  it('fetchTodayGratitude returns null when there is no entry', async () => {
    const action = await run(fetchTodayGratitude());

    expect(action.meta.requestStatus).toBe('fulfilled');
    expect(action.payload).toBeNull();
  });

  it('fetchPastGratitudeEntries orders by document id descending with the limit', async () => {
    seedDoc('users/u1/gratitudeEntries/2026-03-08', {
      entries: ['a'],
      createdAt: Timestamp.fromMillis(1000),
    });
    seedDoc('users/u1/gratitudeEntries/2026-03-09', {entries: ['b']});

    const action = await run(fetchPastGratitudeEntries(7));

    expect(action.payload).toEqual([
      {date: '2026-03-09', entries: ['b'], createdAt: 0},
      {date: '2026-03-08', entries: ['a'], createdAt: 1000},
    ]);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'users/u1/gratitudeEntries',
        constraints: [
          ['orderBy', '__name__', 'desc'],
          ['limit', 7],
        ],
      },
    ]);
  });

  it('saveGratitudeEntry overwrites today with up to three trimmed entries and a server timestamp', async () => {
    const action = await run(
      saveGratitudeEntry([' one ', '', 'two', 'three', 'four']),
    );

    expect(action.payload).toEqual({
      date: TODAY,
      entries: ['one', 'two', 'three'],
      createdAt: NOW,
    });
    expect(getOpLog()).toEqual([
      {
        op: 'set',
        path: `users/u1/gratitudeEntries/${TODAY}`,
        data: {
          entries: ['one', 'two', 'three'],
          createdAt: {__fv: 'serverTimestamp'},
        },
      },
    ]);
  });

  it('saveGratitudeEntry refuses all-blank entries without writing', async () => {
    const action = await run(saveGratitudeEntry(['  ', '']));

    expect(action.payload).toBe('At least one gratitude entry is required');
    expect(getOpLog()).toEqual([]);
  });

  it('a failed read rejects with the error message', async () => {
    failNext('get', new Error('offline'));

    const action = await run(fetchTodayGratitude());

    expect(action.payload).toBe('offline');
  });
});

describe('streak', () => {
  it('fetchStreak reads the user document and returns streakData', async () => {
    const streakData = {
      currentStreak: 2,
      longestStreak: 4,
      lastCheckIn: '2026-03-09',
      checkInDates: ['2026-03-08', '2026-03-09'],
    };
    seedDoc('users/u1', {streakData});

    const action = await run(fetchStreak());

    expect(action.payload).toEqual(streakData);
    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
  });

  it('fetchStreak returns null for a user without streakData', async () => {
    seedDoc('users/u1', {displayName: 'Pat'});

    expect((await run(fetchStreak())).payload).toBeNull();
  });

  it('recordCheckIn updates streakData on the user document', async () => {
    seedDoc('users/u1', {});
    const state = {
      engagement: {
        streak: {
          data: {
            currentStreak: 2,
            longestStreak: 2,
            lastCheckIn: '2026-03-09',
            checkInDates: ['2026-03-08', '2026-03-09'],
          },
        },
      },
    };

    const action = await run(recordCheckIn(), state);

    expect(action.payload).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      lastCheckIn: TODAY,
      checkInDates: ['2026-03-08', '2026-03-09', TODAY],
    });
    expect(getOpLog()).toEqual([
      {op: 'update', path: 'users/u1', data: {streakData: action.payload}},
    ]);
  });
});
