// src/__tests__/callable/compliance.access.test.ts
//
// Owner decisions 2026-12-12: the court export is for the house's owners and
// managers only (live house tier), and every export writes one accounting-
// of-disclosures entry per included resident, with the export record,
// before anything leaves.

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
jest.mock('pdfkit', () => {
  class FakePdf {
    private h: Record<string, (a?: unknown) => void> = {};
    on(e: string, fn: (a?: unknown) => void) {
      this.h[e] = fn;
      return this;
    }
    font() {
      return this;
    }
    fontSize() {
      return this;
    }
    moveDown() {
      return this;
    }
    addPage() {
      return this;
    }
    text() {
      return this;
    }
    end() {
      this.h.data?.(Buffer.from('%PDF'));
      this.h.end?.();
    }
  }
  return { __esModule: true, default: FakePdf };
});
const mockOperatorTier = { tier: 'professional' };
const mockResidents: Array<Record<string, unknown>> = [];
jest.mock('../../api/firestore', () => ({
  getHouse: async () => ({ houseType: 'traditional', superAdminId: 'op-1' }),
  getUser: async (uid: string) =>
    uid === 'op-1'
      ? { subscriptionMetadata: { houseType: 'traditional', tier: mockOperatorTier.tier } }
      : {},
  getGuest: async (id: string) => mockResidents.find((r) => r.id === id),
  getGuestsForHouse: async () => mockResidents,
  getDrugTestsForGuest: async (gid: string) =>
    gid === 'g1'
      ? [{ houseId: 'house-1', testDate: '2026-06-10', result: 'negative', testType: 'urine' }]
      : [],
  getMeetingActivitiesForGuest: async () => [],
  getDisputeDecisions: async () => [],
}));

import { mem } from '../helpers/memFirestore';
import { complianceExport } from '../../callable/compliance';

const H = 'house-1';
const BASIS = { recipient: 'County Drug Court', purpose: 'Monthly compliance report' };
const call = (uid: string, data: object = {}) =>
  (complianceExport as unknown as Function)({
    data: { houseId: H, ...BASIS, ...data },
    auth: { uid },
  });
const docs = (prefix: string): Array<Record<string, any>> =>
  mem.paths(`${prefix}/`).map((p) => ({ id: p.split('/')[1], ...mem.get(p)! }));
const denied = { code: 'permission-denied' };

beforeEach(() => {
  jest.clearAllMocks();
  mem.reset();
  for (const k of Object.keys(mockClaims)) delete mockClaims[k];
  mockOperatorTier.tier = 'professional';
  mockResidents.length = 0;
  mockResidents.push(
    { id: 'g1', displayName: 'Jane Doe', houseId: H, phase: 1 },
    { id: 'g2', displayName: 'Bob Roe', houseId: H, phase: 2 },
  );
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

describe('complianceExport: owners and managers only', () => {
  it.each([
    ['the primary owner', 'op-1', 'owner'],
    ['a co-owner (superAdmin claim)', 'co-owner', 'owner'],
    ['a manager', 'manager', 'manager'],
  ])('lets %s export, recording their tier', async (_label, uid, role) => {
    const result = await call(uid);
    expect(result.available).toBe(true);
    expect(docs('complianceExports')).toEqual([
      expect.objectContaining({ callerUid: uid, callerRole: role }),
    ]);
  });

  it.each([
    ['a peer leader', 'peer'],
    ['a resident', 'resident'],
    ['a revoked manager (stale record, no live claim)', 'ex-manager'],
    ['an outsider', 'stranger'],
  ])('refuses %s, and records nothing', async (_label, uid) => {
    await expect(call(uid)).rejects.toMatchObject(denied);
    expect(docs('complianceExports')).toEqual([]);
    expect(docs('complianceDisclosures')).toEqual([]);
  });

  it("keeps the plan check on the house operator's subscription, for a manager too", async () => {
    mockOperatorTier.tier = 'starter';
    await expect(call('manager')).resolves.toMatchObject({ status: 'upgrade_required' });
  });
});

describe("complianceExport: each resident's accounting of disclosures", () => {
  it('a whole-house export writes one entry per included resident', async () => {
    await call('manager', { startDate: '2026-06-01', endDate: '2026-06-30', format: 'pdf' });

    const [exportDoc] = docs('complianceExports');
    const entries = docs('complianceDisclosures');
    expect(entries.map((e) => e.id).sort()).toEqual([`${exportDoc.id}_g1`, `${exportDoc.id}_g2`]);
    expect(entries.find((e) => e.guestId === 'g1')).toEqual({
      id: `${exportDoc.id}_g1`,
      exportId: exportDoc.id,
      houseId: H,
      guestId: 'g1',
      disclosedAt: expect.any(String),
      recipient: BASIS.recipient,
      purpose: BASIS.purpose,
      exporterRole: 'manager',
      format: 'pdf',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      categories: ['profile', 'drugTests'],
      counts: { drugTests: 1, meetings: 0 },
    });
    expect(entries.find((e) => e.guestId === 'g2')).toMatchObject({ categories: ['profile'] });
    // Never the exporter's identity or any record content.
    const stored = JSON.stringify(entries);
    for (const s of ['manager-uid', 'callerUid', 'Jane', 'negative', 'urine'])
      expect(stored).not.toContain(s);
  });

  it('a single-resident export writes one entry', async () => {
    await call('op-1', { residentId: 'g2' });
    expect(docs('complianceDisclosures')).toEqual([
      expect.objectContaining({ guestId: 'g2', exporterRole: 'owner' }),
    ]);
  });

  it('refuses the export when the accounting cannot be written, and writes nothing', async () => {
    mem.beforeCommit = () => {
      throw new Error('unavailable');
    };
    await expect(call('op-1')).rejects.toMatchObject({ code: 'internal' });
    expect(docs('complianceExports')).toEqual([]);
    expect(docs('complianceDisclosures')).toEqual([]);
  });

  it('writes every entry for a house too large for one batch, the export record last', async () => {
    mockResidents.length = 0;
    for (let i = 0; i < 620; i++)
      mockResidents.push({ id: `r${i}`, displayName: `R ${i}`, houseId: H });

    await call('op-1');

    expect(docs('complianceDisclosures')).toHaveLength(620);
    expect(docs('complianceExports')).toHaveLength(1);
    const exportWrite = mem.writes.findIndex((w) => w.path.startsWith('complianceExports/'));
    const lastEntry = mem.writes
      .map((w) => w.path.startsWith('complianceDisclosures/'))
      .lastIndexOf(true);
    expect(exportWrite).toBeGreaterThan(lastEntry);
  });

  it('logs no names, recipient or purpose', async () => {
    await call('op-1');
    const logged = JSON.stringify([
      ...mockLog.info.mock.calls,
      ...mockLog.error.mock.calls,
      ...mockLog.warn.mock.calls,
    ]);
    for (const s of ['Jane', 'Bob', BASIS.recipient, BASIS.purpose])
      expect(logged).not.toContain(s);
  });
});
