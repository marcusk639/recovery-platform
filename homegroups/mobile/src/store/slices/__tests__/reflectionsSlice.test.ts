/**
 * Characterization of reflectionsSlice at the Firestore boundary: the
 * daily_reflections/{NNN} and groups/{id}/dailyThoughts/{date} reads, doc-id
 * derivation, field whitelisting, payloads, state and rejections. Oddities
 * are pinned as they are, with a comment.
 */
import {
  buildStore,
  docSnapshot,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  freezeTime,
  resetFirebaseFake,
  respondTo,
} from './firebaseFakeExtensions';
import reflections, {
  loadGroupDailyThought,
  loadTodayReflection,
} from '../reflectionsSlice';

const make = () => buildStore({reflections});
const paths = () => firebaseCalls().map(c => `${c.op} ${c.path}`);

beforeEach(() => {
  resetFirebaseFake();
  // Day 69 of 2026 in UTC.
  freezeTime('2026-03-10T23:30:00Z');
});
afterEach(() => jest.useRealTimers());

describe('loadTodayReflection', () => {
  const stamp = fakeTimestamp('2026-01-01T00:00:00Z');
  const doc = {
    dayOfYear: 69,
    title: 'Acceptance',
    body: 'Today...',
    theme: 'acceptance',
    tags: ['a'],
    source: 'original',
    createdAt: stamp,
    updatedAt: stamp,
  };

  it("reads today's UTC day-of-year, zero-padded, keeping only known fields", async () => {
    respondTo(
      'get',
      'daily_reflections/069',
      docSnapshot('069', {...doc, draft: true}),
    );
    const store = make();
    const result: any = await store.dispatch(loadTodayReflection(undefined));
    expect(paths()).toEqual(['get daily_reflections/069']);
    expect(result.payload).toEqual(doc);
    expect(store.getState().reflections).toMatchObject({
      today: doc,
      status: 'succeeded',
      error: null,
    });
  });

  it('prefers an explicit dayOfYear, then a date', async () => {
    const store = make();
    await store.dispatch(
      loadTodayReflection({dayOfYear: 7, date: '2026-12-31'}),
    );
    await store.dispatch(loadTodayReflection({date: '2026-02-01'}));
    await store.dispatch(loadTodayReflection({dayOfYear: 123}));
    expect(paths()).toEqual([
      'get daily_reflections/007',
      'get daily_reflections/032',
      'get daily_reflections/123',
    ]);
  });

  // Oddity: dayOfYear 0 is falsy, so it falls back to today.
  it('treats dayOfYear 0 as today', async () => {
    await make().dispatch(loadTodayReflection({dayOfYear: 0}));
    expect(paths()).toEqual(['get daily_reflections/069']);
  });

  it('fulfills with null when there is no reflection for the day', async () => {
    const result: any = await make().dispatch(loadTodayReflection(undefined));
    expect(result.type).toBe('reflections/loadToday/fulfilled');
    expect(result.payload).toBeNull();
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', 'daily_reflections/069', new Error('offline'));
    const store = make();
    expect(
      ((await store.dispatch(loadTodayReflection(undefined))) as any).payload,
    ).toBe('offline');
    expect(store.getState().reflections).toMatchObject({
      status: 'failed',
      error: 'offline',
    });
    failOn('get', 'daily_reflections/069', {});
    expect(
      ((await make().dispatch(loadTodayReflection(undefined))) as any).payload,
    ).toBe('Failed to load reflection');
  });
});

describe('loadGroupDailyThought', () => {
  const thought = {
    date: '2026-03-10',
    groupId: 'g1',
    content: 'Keep coming back',
    authorId: 'u2',
    authorName: 'Sam',
    createdAt: fakeTimestamp('2026-03-10T08:00:00Z'),
  };

  it("reads the group's thought for today's UTC date, keeping only known fields", async () => {
    respondTo(
      'get',
      'groups/g1/dailyThoughts/2026-03-10',
      docSnapshot('2026-03-10', {...thought, likes: 3}),
    );
    const store = make();
    const result: any = await store.dispatch(
      loadGroupDailyThought({groupId: 'g1'}),
    );
    expect(paths()).toEqual(['get groups/g1/dailyThoughts/2026-03-10']);
    expect(result.payload).toEqual(thought);
    expect(store.getState().reflections.groupThought).toEqual(thought);
  });

  it('reads an explicit date and fulfills with null when it is missing', async () => {
    const result: any = await make().dispatch(
      loadGroupDailyThought({groupId: 'g1', date: '2026-01-05'}),
    );
    expect(paths()).toEqual(['get groups/g1/dailyThoughts/2026-01-05']);
    expect(result.payload).toBeNull();
  });

  // Oddity: no pending/rejected cases, so a failure leaves status, error and
  // the previous thought untouched.
  it('rejects with a payload without touching state', async () => {
    respondTo(
      'get',
      'groups/g1/dailyThoughts/2026-03-10',
      docSnapshot('2026-03-10', thought),
    );
    const store = make();
    await store.dispatch(loadGroupDailyThought({groupId: 'g1'}));
    failOn('get', 'groups/g1/dailyThoughts/2026-03-10', new Error('rules'));
    const result: any = await store.dispatch(
      loadGroupDailyThought({groupId: 'g1'}),
    );
    expect(result.payload).toBe('rules');
    expect(store.getState().reflections).toMatchObject({
      groupThought: thought,
      status: 'idle',
      error: null,
    });
    failOn('get', 'groups/g1/dailyThoughts/2026-03-10', {});
    expect(
      ((await store.dispatch(loadGroupDailyThought({groupId: 'g1'}))) as any)
        .payload,
    ).toBe('Failed to load group thought');
  });
});
