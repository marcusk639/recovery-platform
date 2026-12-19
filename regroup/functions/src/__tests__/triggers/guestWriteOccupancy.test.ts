// M7 (2026-12-15): onGuestWrite keeps houses/{houseId}.currentCapacity equal to
// the house's active residents. A create, a delete, a status change or a move
// recounts (a move recounts both houses); a rent or webhook update does not. A
// recount that changes nothing re-syncs the public listing itself, since no
// house write will.

const mockRecount = jest.fn();
const mockSyncListing = jest.fn();
jest.mock('../../houses/occupancy', () => ({
  ...jest.requireActual('../../houses/occupancy'),
  recountOccupancy: (_db: unknown, ...args: unknown[]) => mockRecount(...args),
}));
jest.mock('../../triggers/firestore/houseListing', () => ({
  syncHouseListing: (...args: unknown[]) => mockSyncListing(...args),
}));
jest.mock('../../rent/guestWriteRent', () => ({ rentOnGuestWrite: async () => 'none' }));
jest.mock('firebase-admin', () => ({
  firestore: () => require('../helpers/memFirestore').memDb,
  auth: () => ({
    getUser: async () => {
      throw Object.assign(new Error('There is no user record'), { code: 'auth/user-not-found' });
    },
    getUsers: async () => ({ users: [] }),
    setCustomUserClaims: jest.fn(),
  }),
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);

import { mem } from '../helpers/memFirestore';
import { onGuestWrite } from '../../triggers/firestore/guestWrite';

const run = onGuestWrite as unknown as (e: unknown) => Promise<void>;
type Doc = Record<string, unknown> | undefined;
const side = (d: Doc) =>
  d
    ? { exists: true, data: () => d, createTime: { toMillis: () => 1 } }
    : { exists: false, data: () => undefined };
const event = (before: Doc, after: Doc, time = new Date().toISOString()) => ({
  id: 'evt-1',
  time,
  params: { guestId: 'g1' },
  data: { before: side(before), after: side(after) },
});
const guest = (extra: Record<string, unknown> = {}) => ({
  houseId: 'h1',
  status: 'active',
  ...extra,
});

beforeEach(() => {
  mem.reset();
  mockRecount.mockReset();
  mockRecount.mockResolvedValue({ kind: 'changed' });
  mockSyncListing.mockReset();
  mockSyncListing.mockResolvedValue('unchanged');
});

it('recounts the house when a guest is created', async () => {
  await run(event(undefined, guest()));
  expect(mockRecount.mock.calls).toEqual([['h1', true]]);
});

it('recounts the house when a guest is deleted (account deletion included)', async () => {
  await run(event(guest(), undefined));
  expect(mockRecount.mock.calls).toEqual([['h1', true]]);
});

it('recounts the house when a resident is discharged', async () => {
  await run(event(guest(), guest({ status: 'discharged' })));
  expect(mockRecount.mock.calls).toEqual([['h1', true]]);
});

it('recounts both houses when a guest moves', async () => {
  await run(event(guest(), guest({ houseId: 'h2' })));
  expect(mockRecount.mock.calls).toEqual([
    ['h1', true],
    ['h2', true],
  ]);
});

it('does not recount on a rent or webhook update', async () => {
  await run(event(guest({ rentOwed: 0 }), guest({ rentOwed: 50000 })));
  expect(mockRecount).not.toHaveBeenCalled();
});

it('re-syncs the listing only when the recount wrote nothing', async () => {
  await run(event(undefined, guest()));
  expect(mockSyncListing).not.toHaveBeenCalled();

  mockRecount.mockResolvedValue({ kind: 'unchanged' });
  await run(event(undefined, guest()));
  expect(mockSyncListing.mock.calls).toEqual([['h1']]);
});

it('rethrows a failed recount so the event is redelivered', async () => {
  mockRecount.mockRejectedValue(new Error('recount boom'));
  await expect(run(event(guest(), guest({ status: 'discharged' })))).rejects.toThrow(
    'recount boom',
  );
});

// A late event (past the retry cutoff) still recounts: the recount reads current
// state and is idempotent. A late failure is logged, not rethrown (no retry).
describe('a stale event', () => {
  const late = () => new Date(Date.now() - 7 * 3600 * 1000).toISOString();
  const loggerError = () =>
    jest.requireMock<{ logger: { error: jest.Mock } }>('firebase-functions').logger.error;

  it('recounts the house of a late create', async () => {
    await run(event(undefined, guest(), late()));
    expect(mockRecount.mock.calls).toEqual([['h1', true]]);
  });

  it('recounts both houses of a late move', async () => {
    await run(event(guest(), guest({ houseId: 'h2' }), late()));
    expect(mockRecount.mock.calls).toEqual([
      ['h1', true],
      ['h2', true],
    ]);
  });

  it('logs a failed late recount by house id and does not throw', async () => {
    loggerError().mockClear();
    mockRecount.mockRejectedValue(new Error('recount boom'));
    await expect(run(event(undefined, guest(), late()))).resolves.toBeUndefined();
    expect(loggerError()).toHaveBeenCalledWith(
      expect.stringContaining('occupancy recount'),
      expect.objectContaining({ houseId: 'h1', error: 'recount boom' }),
    );
  });
});
