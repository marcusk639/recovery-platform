/**
 * Setup for the D27 (OD-10) Oxford suites (oxfordOfficers, oxfordFinanceWrite,
 * oxfordFinanceApprove): one Oxford house on an active plan with an owner, a
 * manager, a peer leader and five residents (a comptroller, a treasurer, a
 * president, a secretary and a plain member), each with an active guest doc.
 * Seats are seeded with `seat()`; nothing is seated by default. Not a suite.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const RULES_PATH = path.resolve(__dirname, '../firestore.rules');
// `firebase emulators:exec` sets this; 127.0.0.1:8080 is the default.
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');

export const HOUSE = 'oxHouse';
export const OWNER = 'owner';
export const MANAGER = 'manager';
export const PEER = 'peer';
export const COMP = 'comp';
export const TREAS = 'treas';
export const PRES = 'pres';
export const SEC = 'sec';
export const MEMBER = 'member';

export const ROLES = ['president', 'treasurer', 'secretary', 'comptroller'] as const;
export type Role = (typeof ROLES)[number];

const guestClaim = { guest: { [HOUSE]: true } };
export const CLAIMS: Record<string, Record<string, unknown>> = {
  [OWNER]: { superAdmin: { [HOUSE]: true }, admin: { [HOUSE]: true } },
  [MANAGER]: { admin: { [HOUSE]: true } },
  [PEER]: { admin: { [HOUSE]: true }, guest: { [HOUSE]: true } },
  [COMP]: guestClaim,
  [TREAS]: guestClaim,
  [PRES]: guestClaim,
  [SEC]: guestClaim,
  [MEMBER]: guestClaim,
};
const TIERS: Record<string, Record<string, unknown>> = {
  [OWNER]: { tier: 'owner', primary: true },
  [MANAGER]: { tier: 'manager' },
  [PEER]: { tier: 'peerLeader' },
};
/** Each seatable account's guest doc id. */
export const GUEST_OF = (uid: string) => `g-${uid}`;

export const future = () => Timestamp.fromMillis(Date.now() + 30 * 86400000);
export const past = () => Timestamp.fromMillis(Date.now() - 86400000);

/** A seat as this build's OfficerManagement writes it (role-keyed, staff-assigned). */
export const seatDoc = (role: Role, uid: string, extra: Record<string, unknown> = {}) => ({
  id: role,
  role,
  houseId: HOUSE,
  isActive: true,
  name: `Officer ${uid}`,
  userId: uid,
  guestId: GUEST_OF(uid),
  termStartDate: '2026-12-01',
  termEndDate: '2027-05-30',
  termEndsAt: future(),
  electedAt: '2026-12-01T00:00:00.000Z',
  ...extra,
});

/** A record as this build's FinancialRecordForm writes it. */
export const record = (uid: string, extra: Record<string, unknown> = {}) => ({
  id: 'r1',
  houseId: HOUSE,
  period: '2026-12-14',
  status: 'draft',
  incomeLines: [{ category: 'EES Collected', amount: 50000 }],
  expenseLines: [],
  billsDue: [],
  breakdown: [{ category: 'EES Collected', amount: 50000 }],
  beginningCheckingBalance: 0,
  endingCheckingBalance: 50000,
  totalIncome: 50000,
  totalExpenses: 0,
  balance: 50000,
  submittedBy: uid,
  lastEditedBy: uid,
  submittedAt: '2026-12-14T00:00:00.000Z',
  approvedByVote: false,
  ...extra,
});

/** A copy of `data` without `key` (a seat or record missing one field). */
export const without = (data: Record<string, unknown>, key: string) =>
  Object.fromEntries(Object.entries(data).filter(([k]) => k !== key));

/** Registers the suite's hooks and returns its helpers. Each suite passes its own project id. */
export function setupOxfordRulesEnv(projectId: string) {
  let testEnv: RulesTestEnvironment;
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId,
      firestore: { rules: fs.readFileSync(RULES_PATH, 'utf8'), host: HOST, port: Number(PORT) },
    });
  });
  afterAll(() => testEnv.cleanup());

  const seed = (p: string, data: Record<string, unknown>) =>
    testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), p), data));

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed(`houses/${HOUSE}`, {
      id: HOUSE,
      name: 'Oxford House',
      houseType: 'oxford',
      subscriptionStatus: 'active',
    });
    for (const [uid, record] of Object.entries(TIERS)) {
      await seed(`house-roles/${HOUSE}_${uid}`, { houseId: HOUSE, uid, ...record });
    }
    for (const uid of [PEER, COMP, TREAS, PRES, SEC, MEMBER]) {
      await seed(`guests/${GUEST_OF(uid)}`, { houseId: HOUSE, userId: uid, status: 'active' });
    }
  });

  return {
    seed,
    db: (uid: string) => testEnv.authenticatedContext(uid, CLAIMS[uid] ?? {}).firestore(),
    /** A signed-in account with no claims for the house (e.g. a moved-out resident). */
    noClaims: (uid: string) => testEnv.authenticatedContext(uid, {}).firestore(),
    seat: (role: Role, uid: string, extra: Record<string, unknown> = {}) =>
      seed(`houses/${HOUSE}/officers/${role}`, seatDoc(role, uid, extra)),
  };
}
