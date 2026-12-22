/**
 * Characterization of engagementSlice's gratitude-journal thunks at the
 * Firestore boundary: users/{uid}/gratitudeEntries paths, query constraints,
 * written data, document mapping, payloads, state and rejections. Oddities
 * are pinned as they are, with a comment.
 */
import {
  DOCUMENT_ID,
  SERVER_TIMESTAMP,
  buildStore,
  docSnapshot,
  failOn,
  firebaseCalls,
  freezeTime,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
  signOut,
} from './firebaseFakeExtensions';
import engagement, {
  fetchPastGratitudeEntries,
  fetchTodayGratitude,
  saveGratitudeEntry,
} from '../engagementSlice';

const ENTRIES = 'users/user-1/gratitudeEntries';
// 23:30 UTC: the entry date is the UTC day, whatever the device zone says.
const NOW_MS = Date.parse('2026-03-10T23:30:00Z');
const TODAY = `${ENTRIES}/2026-03-10`;
const millis = (ms: number) => ({toMillis: () => ms});
const make = () => buildStore({engagement});

beforeEach(() => {
  resetFirebaseFake();
  freezeTime('2026-03-10T23:30:00Z');
});
afterEach(() => jest.useRealTimers());

describe('fetchTodayGratitude', () => {
  it("reads today's UTC entry and maps it to a GratitudeEntry", async () => {
    respondTo(
      'get',
      TODAY,
      docSnapshot('2026-03-10', {
        entries: ['coffee', 'sponsor'],
        createdAt: millis(111),
        mood: 'ignored',
      }),
    );
    const store = make();
    const result: any = await store.dispatch(fetchTodayGratitude());
    expect(firebaseCalls()).toEqual([{op: 'get', path: TODAY}]);
    const entry = {
      date: '2026-03-10',
      entries: ['coffee', 'sponsor'],
      createdAt: 111,
    };
    expect(result.payload).toEqual(entry);
    expect(store.getState().engagement.gratitude).toMatchObject({
      todayEntry: entry,
      status: 'succeeded',
    });
  });

  it('falls back to now and no entries when the fields are missing', async () => {
    respondTo('get', TODAY, docSnapshot('2026-03-10', {createdAt: 'x'}));
    const result: any = await make().dispatch(fetchTodayGratitude());
    expect(result.payload).toEqual({
      date: '2026-03-10',
      entries: [],
      createdAt: NOW_MS,
    });
  });

  it('fulfills with null when there is no entry today', async () => {
    const store = make();
    const result: any = await store.dispatch(fetchTodayGratitude());
    expect(result.type).toBe('engagement/fetchTodayGratitude/fulfilled');
    expect(result.payload).toBeNull();
    expect(store.getState().engagement.gratitude.status).toBe('succeeded');
  });

  it('rejects signed-out callers with a payload, before any read', async () => {
    signOut();
    const store = make();
    const result: any = await store.dispatch(fetchTodayGratitude());
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().engagement.gratitude).toMatchObject({
      status: 'failed',
      error: 'Not authenticated',
    });
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', TODAY, new Error('offline'));
    expect(
      ((await make().dispatch(fetchTodayGratitude())) as any).payload,
    ).toBe('offline');
    failOn('get', TODAY, {});
    expect(
      ((await make().dispatch(fetchTodayGratitude())) as any).payload,
    ).toBe('Failed to fetch gratitude entry');
  });
});

describe('fetchPastGratitudeEntries', () => {
  it('reads the newest 30 entries by document id, mapping missing createdAt to 0', async () => {
    respondTo(
      'get',
      ENTRIES,
      querySnapshot([
        {id: '2026-03-09', data: {entries: ['a'], createdAt: millis(9)}},
        {id: '2026-03-08', data: {}},
      ]),
    );
    const store = make();
    const result: any = await store.dispatch(
      fetchPastGratitudeEntries(undefined as any),
    );
    expect(firebaseCalls()).toEqual([
      {
        op: 'get',
        path: ENTRIES,
        constraints: [
          ['orderBy', DOCUMENT_ID, 'desc'],
          ['limit', 30],
        ],
      },
    ]);
    expect(result.payload).toEqual([
      {date: '2026-03-09', entries: ['a'], createdAt: 9},
      {date: '2026-03-08', entries: [], createdAt: 0},
    ]);
    expect(store.getState().engagement.gratitude.pastEntries).toEqual(
      result.payload,
    );
  });

  it('honours an explicit limit', async () => {
    await make().dispatch(fetchPastGratitudeEntries(5));
    expect(firebaseCalls()[0].constraints).toEqual([
      ['orderBy', DOCUMENT_ID, 'desc'],
      ['limit', 5],
    ]);
  });

  // Oddity: its pending case does not clear an earlier error, and it shares
  // gratitude.status with fetchTodayGratitude.
  it('keeps an earlier error after succeeding', async () => {
    failOn('get', TODAY, new Error('offline'));
    const store = make();
    await store.dispatch(fetchTodayGratitude());
    await store.dispatch(fetchPastGratitudeEntries(5));
    expect(store.getState().engagement.gratitude).toMatchObject({
      status: 'succeeded',
      error: 'offline',
    });
  });

  it('rejects signed-out callers and read failures with a payload', async () => {
    signOut();
    expect(
      ((await make().dispatch(fetchPastGratitudeEntries(5))) as any).payload,
    ).toBe('Not authenticated');
    resetFirebaseFake();
    failOn('get', ENTRIES, new Error('index'));
    const store = make();
    expect(
      ((await store.dispatch(fetchPastGratitudeEntries(5))) as any).payload,
    ).toBe('index');
    expect(store.getState().engagement.gratitude.status).toBe('failed');
  });
});

describe('saveGratitudeEntry', () => {
  it('writes up to three trimmed, non-blank entries with a server timestamp', async () => {
    const store = make();
    const result: any = await store.dispatch(
      saveGratitudeEntry([' coffee ', '', 'sponsor', '  ', 'sleep', 'walk']),
    );
    expect(firebaseCalls()).toEqual([
      {
        op: 'set',
        path: TODAY,
        data: {
          entries: ['coffee', 'sponsor', 'sleep'],
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ]);
    // The payload's createdAt is the device clock, not the server's.
    const entry = {
      date: '2026-03-10',
      entries: ['coffee', 'sponsor', 'sleep'],
      createdAt: NOW_MS,
    };
    expect(result.payload).toEqual(entry);
    expect(store.getState().engagement.gratitude).toMatchObject({
      saveStatus: 'saved',
      todayEntry: entry,
      pastEntries: [entry],
    });
  });

  it("replaces today's entry in pastEntries instead of adding another", async () => {
    respondTo(
      'get',
      ENTRIES,
      querySnapshot([
        {id: '2026-03-10', data: {entries: ['old']}},
        {id: '2026-03-09', data: {entries: ['older']}},
      ]),
    );
    const store = make();
    await store.dispatch(fetchPastGratitudeEntries(5));
    await store.dispatch(saveGratitudeEntry(['new']));
    expect(
      store.getState().engagement.gratitude.pastEntries.map(e => e.entries),
    ).toEqual([['new'], ['older']]);
  });

  it('rejects blank entries without writing', async () => {
    const store = make();
    const result: any = await store.dispatch(saveGratitudeEntry([' ', '']));
    expect(result.payload).toBe('At least one gratitude entry is required');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().engagement.gratitude.saveStatus).toBe('failed');
  });

  it('checks sign-in before validating the entries', async () => {
    signOut();
    const result: any = await make().dispatch(saveGratitudeEntry(['']));
    expect(result.payload).toBe('Not authenticated');
  });

  it('rejects with the write error and keeps todayEntry', async () => {
    failOn('set', TODAY, new Error('rules'));
    const store = make();
    const result: any = await store.dispatch(saveGratitudeEntry(['coffee']));
    expect(result.payload).toBe('rules');
    expect(store.getState().engagement.gratitude).toMatchObject({
      saveStatus: 'failed',
      error: 'rules',
      todayEntry: null,
    });
  });
});
