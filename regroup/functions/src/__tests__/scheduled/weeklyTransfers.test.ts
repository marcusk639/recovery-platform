/**
 * Tests for the `weeklyTransfers` scheduled function, through its export.
 *
 * The v2 `onSchedule` API wraps a handler and registers Cloud Scheduler
 * metadata. We mock `onSchedule` to return the raw handler function so we
 * can invoke it directly in tests, exactly matching the pattern used by
 * `src/__tests__/scheduled/index.test.ts`. `admin.firestore()` is the
 * in-memory FakeFirestore, and the week-summary recompute is the real one.
 */
import { FakeFirestore, asFirestore } from '../activities/fakeFirestore';

// Mock firebase-functions/v2/scheduler BEFORE importing the module under test.
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: jest.fn((_opts: unknown, handler: unknown) => handler),
}));

const mockDb: { current: FakeFirestore | null } = { current: null };

// Mock firebase-admin (imported transitively via api/firestore); firestore() is
// the fake the test seeds.
jest.mock('firebase-admin', () => ({
  apps: [{}],
  initializeApp: jest.fn(),
  app: jest.fn(() => ({})),
  firestore: jest.fn(() =>
    mockDb.current ? mockDb.current : { collection: jest.fn(() => ({ doc: jest.fn() })) },
  ),
}));

import { weeklyTransfers } from '../../scheduled';

const handler = weeklyTransfers as unknown as (e: unknown) => Promise<void>;
let db: FakeFirestore;

beforeEach(() => {
  db = new FakeFirestore();
  mockDb.current = db;
  db.seed('houses', 'h1', { timezone: 'America/Chicago' });
  db.seed('houses', 'h2', { timezone: 'America/Los_Angeles' });
  db.seed('guests', 'g1', { houseId: 'h1', status: 'active', userId: 'u1' });
  db.seed('guests', 'g2', { houseId: 'h2', status: 'active', userId: 'u2' });
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDb.current = null;
  jest.restoreAllMocks();
});

describe('weeklyTransfers (scheduled handler)', () => {
  it('gives every active resident a summary for the week that is ending', async () => {
    await handler({ scheduleTime: '2026-01-18T08:00:00Z' });

    expect(db.read('week-summaries', 'g1_2026-01-12')).toMatchObject({
      houseId: 'h1',
      activityCount: 0,
    });
    expect(db.read('week-summaries', 'g2_2026-01-12')).toMatchObject({
      houseId: 'h2',
      activityCount: 0,
    });
  });

  it("picks the week from the event's scheduleTime", async () => {
    await handler({ scheduleTime: '2026-01-25T08:00:00Z' });

    expect(db.read('week-summaries', 'g1_2026-01-19')).toBeDefined();
    expect(db.read('week-summaries', 'g1_2026-01-12')).toBeUndefined();
  });

  it('uses the current week when the event has no scheduleTime', async () => {
    jest.useFakeTimers({ now: new Date('2026-01-18T08:00:00Z'), advanceTimers: true });
    try {
      await handler({});
    } finally {
      jest.useRealTimers();
    }

    expect(db.read('week-summaries', 'g1_2026-01-12')).toBeDefined();
  });

  it('fails the run when a resident fails, after covering the others', async () => {
    db.failTransactions = 1;

    // The scheduled function rejects, so Cloud Scheduler and the alert record it.
    await expect(handler({ scheduleTime: '2026-01-18T08:00:00Z' })).rejects.toThrow(
      'weeklyTransfers: 1 of 2 residents failed',
    );
    expect(db.read('week-summaries', 'g2_2026-01-12')).toBeDefined();
  });

  it('never rewrites a house or resident document', async () => {
    await handler({ scheduleTime: '2026-01-18T08:00:00Z' });

    expect(db.writes.every((w) => w.collection === 'week-summaries')).toBe(true);
    expect(db.read('houses', 'h1')).toEqual({ timezone: 'America/Chicago' });
    expect(db.read('guests', 'g1')).toEqual({ houseId: 'h1', status: 'active', userId: 'u1' });
  });
});
