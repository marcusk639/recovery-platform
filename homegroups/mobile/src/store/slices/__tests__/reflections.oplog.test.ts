/**
 * reflectionsSlice against the normalized Firebase operation log: the daily
 * reflection read by zero-padded day of year, and the group's daily thought.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {loadGroupDailyThought, loadTodayReflection} from '../reflectionsSlice';

const NOW = Date.parse('2026-03-10T15:00:00.000Z'); // day 69 of 2026

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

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
});

afterEach(() => {
  jest.useRealTimers();
});

describe('loadTodayReflection', () => {
  it('reads daily_reflections by the zero-padded day of year', async () => {
    seedDoc('daily_reflections/007', {
      dayOfYear: 7,
      title: 'Acceptance',
      body: 'b',
      theme: 't',
      tags: ['x'],
      source: 's',
    });

    const action = await run(loadTodayReflection({dayOfYear: 7}));

    expect(action.payload).toEqual(
      expect.objectContaining({dayOfYear: 7, title: 'Acceptance', tags: ['x']}),
    );
    expect(getOpLog()).toEqual([{op: 'get', path: 'daily_reflections/007'}]);
  });

  it('derives the day from a date, or from today', async () => {
    await run(loadTodayReflection({date: '2026-02-01'}));
    await run(loadTodayReflection(undefined));

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'daily_reflections/032'},
      {op: 'get', path: 'daily_reflections/069'},
    ]);
  });

  it('returns null for a missing day and rejects on a read error', async () => {
    expect(
      (await run(loadTodayReflection({dayOfYear: 200}))).payload,
    ).toBeNull();

    failNext('get', new Error('offline'));
    expect((await run(loadTodayReflection({dayOfYear: 1}))).payload).toBe(
      'offline',
    );
  });
});

describe('loadGroupDailyThought', () => {
  it("reads the group's thought for the given date", async () => {
    seedDoc('groups/g1/dailyThoughts/2026-03-01', {
      date: '2026-03-01',
      groupId: 'g1',
      content: 'One day at a time',
      authorId: 'u1',
      authorName: 'Pat',
    });

    const action = await run(
      loadGroupDailyThought({groupId: 'g1', date: '2026-03-01'}),
    );

    expect(action.payload).toEqual(
      expect.objectContaining({content: 'One day at a time', groupId: 'g1'}),
    );
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1/dailyThoughts/2026-03-01'},
    ]);
  });

  it("defaults to today's UTC date and returns null when there is none", async () => {
    const action = await run(loadGroupDailyThought({groupId: 'g1'}));

    expect(action.payload).toBeNull();
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g1/dailyThoughts/2026-03-10'},
    ]);
  });
});
