/**
 * Characterization of engagementSlice's streak thunks at the Firestore
 * boundary: the users/{uid} read of streakData, the update that records a
 * check-in, payloads, state and rejections. Oddities are pinned as they
 * are, with a comment.
 */
import {
  buildStore,
  docSnapshot,
  failOn,
  firebaseCalls,
  freezeTime,
  resetFirebaseFake,
  respondTo,
  signOut,
} from './firebaseFakeExtensions';
import engagement, {fetchStreak, recordCheckIn} from '../engagementSlice';

const USER = 'users/user-1';
const make = () => buildStore({engagement});
const streak = (lastCheckIn: string | null, current = 4, longest = 9) => ({
  currentStreak: current,
  longestStreak: longest,
  lastCheckIn,
  checkInDates: lastCheckIn ? [lastCheckIn] : [],
});

beforeEach(() => {
  resetFirebaseFake();
  freezeTime('2026-03-10T23:30:00Z');
});
afterEach(() => jest.useRealTimers());

describe('fetchStreak', () => {
  it('reads streakData from the user document as stored', async () => {
    const stored = {...streak('2026-03-09'), extra: true};
    respondTo(
      'get',
      USER,
      docSnapshot('user-1', {streakData: stored, name: 'x'}),
    );
    const store = make();
    const result: any = await store.dispatch(fetchStreak());
    expect(firebaseCalls()).toEqual([{op: 'get', path: USER}]);
    expect(result.payload).toEqual(stored);
    expect(store.getState().engagement.streak).toMatchObject({
      data: stored,
      status: 'succeeded',
    });
  });

  it('fulfills with null for a missing user or a user without streakData', async () => {
    expect(((await make().dispatch(fetchStreak())) as any).payload).toBeNull();
    respondTo('get', USER, docSnapshot('user-1', {}));
    const result: any = await make().dispatch(fetchStreak());
    expect(result.type).toBe('engagement/fetchStreak/fulfilled');
    expect(result.payload).toBeNull();
  });

  it('rejects signed-out callers before reading', async () => {
    signOut();
    const store = make();
    const result: any = await store.dispatch(fetchStreak());
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().engagement.streak.error).toBe('Not authenticated');
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', USER, new Error('offline'));
    expect(((await make().dispatch(fetchStreak())) as any).payload).toBe(
      'offline',
    );
    failOn('get', USER, {});
    expect(((await make().dispatch(fetchStreak())) as any).payload).toBe(
      'Failed to fetch streak',
    );
  });
});

describe('recordCheckIn', () => {
  it('starts a streak from empty state with one update and no read', async () => {
    const store = make();
    const result: any = await store.dispatch(recordCheckIn());
    const first = {
      currentStreak: 1,
      longestStreak: 1,
      lastCheckIn: '2026-03-10',
      checkInDates: ['2026-03-10'],
    };
    expect(firebaseCalls()).toEqual([
      {op: 'update', path: USER, data: {streakData: first}},
    ]);
    expect(result.payload).toEqual(first);
    expect(store.getState().engagement.streak).toMatchObject({
      data: first,
      status: 'succeeded',
    });
  });

  it('extends the streak held in state, not one read from Firestore', async () => {
    respondTo(
      'get',
      USER,
      docSnapshot('user-1', {streakData: streak('2026-03-09')}),
    );
    const store = make();
    await store.dispatch(fetchStreak());
    await store.dispatch(recordCheckIn());
    expect(firebaseCalls().map(c => c.op)).toEqual(['get', 'update']);
    expect(firebaseCalls()[1].data).toEqual({
      streakData: {
        currentStreak: 5,
        longestStreak: 9,
        lastCheckIn: '2026-03-10',
        checkInDates: ['2026-03-09', '2026-03-10'],
      },
    });
  });

  it('resets after a gap but keeps the longest streak', async () => {
    respondTo(
      'get',
      USER,
      docSnapshot('user-1', {streakData: streak('2026-03-01')}),
    );
    const store = make();
    await store.dispatch(fetchStreak());
    await store.dispatch(recordCheckIn());
    expect(store.getState().engagement.streak.data).toMatchObject({
      currentStreak: 1,
      longestStreak: 9,
    });
  });

  // Oddity: a second check-in on the same day still writes, unchanged.
  it('rewrites the unchanged streak on a same-day check-in', async () => {
    const today = streak('2026-03-10');
    respondTo('get', USER, docSnapshot('user-1', {streakData: today}));
    const store = make();
    await store.dispatch(fetchStreak());
    await store.dispatch(recordCheckIn());
    expect(firebaseCalls()[1]).toEqual({
      op: 'update',
      path: USER,
      data: {streakData: today},
    });
  });

  it('rejects with the update error and keeps the old streak', async () => {
    failOn('update', USER, new Error('no user doc'));
    const store = make();
    const result: any = await store.dispatch(recordCheckIn());
    expect(result.payload).toBe('no user doc');
    expect(store.getState().engagement.streak).toMatchObject({
      data: null,
      status: 'failed',
      error: 'no user doc',
    });
  });

  it('rejects signed-out callers before writing', async () => {
    signOut();
    const result: any = await make().dispatch(recordCheckIn());
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
  });
});
