// src/__tests__/callable/weeklyReportExport.test.ts
//
// Owner decision 2026-12-15: the phone's weekly compliance report (one
// resident's week, built and shared on the device) is recorded on the server
// before the PDF is built. Only the house's owners and managers may record
// it; the record is one complianceExports doc marked as a weekly report plus
// the resident's accounting-of-disclosures entry, and the response carries
// the 42 CFR part 2 notice the PDF prints.

const mockClaims: Record<string, Record<string, unknown>> = {};
jest.mock('firebase-admin', () => {
  const { memDb, fieldValue } = require('../helpers/memFirestore');
  return {
    firestore: Object.assign(() => memDb, { FieldValue: fieldValue }),
    auth: () => ({
      getUser: async (uid: string) => ({ uid, customClaims: mockClaims[uid] ?? {} }),
    }),
  };
});
// The audit writer takes FieldValue from firebase-admin/firestore (it is
// undefined on the functions emulator's admin.firestore).
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: require('../helpers/memFirestore').fieldValue,
}));
jest.mock('firebase-functions/v2/https', () => ({
  ...jest.requireActual('firebase-functions/v2/https'),
  onCall: (_o: any, handler?: Function) => (typeof _o === 'function' ? _o : handler),
}));
const mockLog = { info: jest.fn(), error: jest.fn(), warn: jest.fn() };
jest.mock('firebase-functions', () => ({ logger: mockLog }));
const mockGuests: Record<string, Record<string, unknown>> = {};
jest.mock('../../api/firestore', () => ({
  getGuest: async (id: string) => mockGuests[id],
}));

import { mem } from '../helpers/memFirestore';
import { recordWeeklyReportExport } from '../../callable/weeklyReportExport';
import { PART2_REDISCLOSURE_NOTICE } from '../../callable/complianceNotice';

const H = 'house-1';
const INPUT = {
  houseId: H,
  guestId: 'g1',
  weekStart: '2026-12-07',
  recipient: 'County Drug Court',
  purpose: 'Weekly compliance check-in',
};
const call = (uid: string | null, data: object = {}, token: object = {}) =>
  (recordWeeklyReportExport as unknown as Function)({
    data: { ...INPUT, ...data },
    ...(uid ? { auth: { uid, token } } : {}),
  });
// "Now" for the week range: INPUT's week and 2026-12-28 are in the past year.
const NOW = Date.parse('2027-01-05T12:00:00Z');
const docs = (prefix: string): Array<Record<string, any>> =>
  mem.paths(`${prefix}/`).map((p) => ({ id: p.split('/')[1], ...mem.get(p)! }));
const nothingWritten = () => {
  expect(docs('complianceExports')).toEqual([]);
  expect(docs('complianceDisclosures')).toEqual([]);
};

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mem.reset();
  for (const k of Object.keys(mockClaims)) delete mockClaims[k];
  for (const k of Object.keys(mockGuests)) delete mockGuests[k];
  mockGuests.g1 = { firstName: 'Jane', lastName: 'Doe', houseId: H, phase: 1 };
  mockGuests['g-elsewhere'] = { firstName: 'Bob', lastName: 'Roe', houseId: 'house-2' };
  // The primary owner (record), a co-owner (superAdmin claim), a manager and a
  // peer leader (admin claim + record), a resident (guest claim).
  mem.seed(`house-roles/${H}_op-1`, { houseId: H, tier: 'owner', primary: true });
  mockClaims['co-owner'] = { superAdmin: { [H]: true }, admin: { [H]: true } };
  mockClaims['manager'] = { admin: { [H]: true } };
  mem.seed(`house-roles/${H}_manager`, { houseId: H, tier: 'manager' });
  mockClaims['peer'] = { admin: { [H]: true }, guest: { [H]: true } };
  mem.seed(`house-roles/${H}_peer`, { houseId: H, tier: 'peerLeader' });
  mockClaims['resident'] = { guest: { [H]: true } };
  // Revoked: the stale record remains, the live claims don't.
  mem.seed(`house-roles/${H}_ex-manager`, { houseId: H, tier: 'manager' });
});

describe('recordWeeklyReportExport: owners and managers only', () => {
  it.each([
    ['the primary owner', 'op-1', 'owner'],
    ['a co-owner (superAdmin claim)', 'co-owner', 'owner'],
    ['a manager', 'manager', 'manager'],
  ])('lets %s record the report, with their tier', async (_label, uid, role) => {
    const result = await call(uid);
    const [exportDoc] = docs('complianceExports');
    expect(result).toEqual({ exportId: exportDoc.id, notice: PART2_REDISCLOSURE_NOTICE });
    expect(exportDoc).toMatchObject({ callerUid: uid, callerRole: role });
  });

  it.each([
    ['a peer leader', 'peer'],
    ['a resident', 'resident'],
    ['a revoked manager (stale record, no live claim)', 'ex-manager'],
    ['an outsider', 'stranger'],
  ])('refuses %s, and records nothing', async (_label, uid) => {
    await expect(call(uid)).rejects.toMatchObject({ code: 'permission-denied' });
    nothingWritten();
  });

  it('refuses the shared demo account (its claim), even as an owner, and records nothing', async () => {
    await expect(call('op-1', {}, { demo: true })).rejects.toMatchObject({
      code: 'permission-denied',
      message: 'This functionality is disabled in demo mode.',
    });
    nothingWritten();
  });

  it('refuses a signed-out caller', async () => {
    await expect(call(null)).rejects.toMatchObject({ code: 'unauthenticated' });
    nothingWritten();
  });

  it.each([
    ['a resident of another house', 'g-elsewhere'],
    ['an unknown resident', 'nobody'],
  ])('refuses %s as not found, and records nothing', async (_label, guestId) => {
    await expect(call('op-1', { guestId })).rejects.toMatchObject({ code: 'not-found' });
    nothingWritten();
  });
});

describe('recordWeeklyReportExport: input', () => {
  it.each([
    ['no recipient', { recipient: undefined }],
    ['a blank recipient', { recipient: '   ' }],
    ['a recipient over 200 characters', { recipient: 'x'.repeat(201) }],
    ['no purpose', { purpose: undefined }],
    ['a blank purpose', { purpose: ' \n ' }],
    ['a purpose over 500 characters', { purpose: 'x'.repeat(501) }],
    ['no week', { weekStart: undefined }],
    ['a week that is not YYYY-MM-DD', { weekStart: '2026-12-7' }],
    ['a week that is not a calendar date', { weekStart: '2026-02-30' }],
    ['no resident', { guestId: '' }],
    ['no house', { houseId: '' }],
    ['a house id with a slash', { houseId: 'house-1/x' }],
    ['a resident id that is a path', { guestId: 'a/b/c' }],
    ['a resident id with a dot segment', { guestId: '..' }],
    ['a house id over 128 characters', { houseId: 'h'.repeat(129) }],
    ['a week that starts more than a day ahead', { weekStart: '2027-01-07' }],
    ['a week more than a year back', { weekStart: '2026-01-04' }],
  ])('refuses %s, and records nothing', async (_label, data) => {
    await expect(call('op-1', data)).rejects.toMatchObject({ code: 'invalid-argument' });
    nothingWritten();
  });

  it.each([
    ['the current week, started yesterday', '2027-01-04'],
    ['a week starting tomorrow (a house zone ahead of UTC)', '2027-01-06'],
    ['a week a year back', '2026-01-05'],
  ])('accepts %s', async (_label, weekStart) => {
    await expect(call('op-1', { weekStart })).resolves.toMatchObject({
      exportId: expect.any(String),
    });
  });

  it('stores the recipient and purpose trimmed', async () => {
    await call('op-1', { recipient: '  Probation office ', purpose: ' Review\t' });
    expect(docs('complianceExports')[0]).toMatchObject({
      recipient: 'Probation office',
      purpose: 'Review',
    });
  });
});

describe('recordWeeklyReportExport: the record', () => {
  it('writes one export record, marked as a weekly report, for the week', async () => {
    await call('manager');
    expect(docs('complianceExports')).toEqual([
      {
        id: expect.any(String),
        kind: 'weeklyReport',
        houseId: H,
        residentId: 'g1',
        guestIds: ['g1'],
        callerUid: 'manager',
        callerRole: 'manager',
        recipient: INPUT.recipient,
        purpose: INPUT.purpose,
        format: 'pdf',
        startDate: '2026-12-07',
        endDate: '2026-12-13',
        categories: [
          'profile',
          'phase',
          'meetings',
          'chores',
          'workHours',
          'medication',
          'supporterMeetings',
        ],
        createdAt: expect.any(String),
      },
    ]);
  });

  it("writes the resident's one accounting entry, with the categories and no counts", async () => {
    await call('manager');
    const [exportDoc] = docs('complianceExports');
    expect(docs('complianceDisclosures')).toEqual([
      {
        id: `${exportDoc.id}_g1`,
        exportId: exportDoc.id,
        kind: 'weeklyReport',
        houseId: H,
        guestId: 'g1',
        disclosedAt: expect.any(String),
        recipient: INPUT.recipient,
        purpose: INPUT.purpose,
        exporterRole: 'manager',
        format: 'pdf',
        startDate: '2026-12-07',
        endDate: '2026-12-13',
        categories: exportDoc.categories,
      },
    ]);
    // Never the exporter's identity or any record content.
    const stored = JSON.stringify(docs('complianceDisclosures'));
    for (const s of ['callerUid', 'Jane', 'Doe']) expect(stored).not.toContain(s);
  });

  it('ends the week six days on, across a month and year', async () => {
    await call('op-1', { weekStart: '2026-12-28' });
    expect(docs('complianceExports')[0]).toMatchObject({
      startDate: '2026-12-28',
      endDate: '2027-01-03',
    });
  });

  it('refuses with a sanitized error when the record cannot be written, and writes nothing', async () => {
    mem.beforeCommit = () => {
      throw new Error('unavailable: backend detail');
    };
    const error = await call('op-1').catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'internal' });
    expect((error as Error).message).not.toContain('backend detail');
    nothingWritten();
  });

  it('logs no names, recipient or purpose', async () => {
    await call('op-1');
    mem.beforeCommit = () => {
      throw new Error('unavailable');
    };
    await call('op-1').catch(() => undefined);
    await call('peer').catch(() => undefined);
    const logged = JSON.stringify([
      ...mockLog.info.mock.calls,
      ...mockLog.error.mock.calls,
      ...mockLog.warn.mock.calls,
    ]);
    for (const s of ['Jane', 'Doe', INPUT.recipient, INPUT.purpose])
      expect(logged).not.toContain(s);
  });
});
