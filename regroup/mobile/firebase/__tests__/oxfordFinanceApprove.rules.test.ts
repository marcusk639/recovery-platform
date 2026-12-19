/**
 * D27 (OD-10, 2026-12-18): approving and rejecting an Oxford house's
 * financial records. canApprove is an owner or manager (callerRank >= 2) or the
 * treasurer or president seat holder; there is no fallback to other officers.
 * Nobody approves or rejects a record they submitted or last edited. An
 * approved record never changes. Rejection names the rejector.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js oxfordFinance"
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, updateDoc } from 'firebase/firestore';
import {
  COMP,
  HOUSE,
  MANAGER,
  OWNER,
  PEER,
  PRES,
  SEC,
  TREAS,
  past,
  record,
  setupOxfordRulesEnv,
} from './oxfordRulesHarness';

const env = setupOxfordRulesEnv('demo-d27-finance-approve-rules');
const recRef = (uid: string) => doc(env.db(uid), `houses/${HOUSE}/financial-records/r1`);
const NOW = '2026-12-16T12:00:00.000Z';
const approve = (uid: string, extra: Record<string, unknown> = {}) =>
  updateDoc(recRef(uid), { status: 'approved', approvedBy: uid, approvedAt: NOW, ...extra });
const reject = (uid: string, extra: Record<string, unknown> = {}) =>
  updateDoc(recRef(uid), {
    status: 'rejected',
    rejectedBy: uid,
    rejectedAt: NOW,
    rejectionReason: 'Totals do not match the bank statement',
    ...extra,
  });
const seedRecord = (extra: Record<string, unknown> = {}) =>
  env.seed(`houses/${HOUSE}/financial-records/r1`, record(COMP, { status: 'submitted', ...extra }));

beforeEach(async () => {
  await env.seat('comptroller', COMP);
  await env.seat('treasurer', TREAS);
  await env.seat('president', PRES);
  await env.seat('secretary', SEC);
  await seedRecord();
});

describe('approve', () => {
  it.each([
    ['the treasurer', TREAS],
    ['the president', PRES],
    ['a manager', MANAGER],
    ['the owner', OWNER],
  ])("ALLOWS %s to approve the comptroller's submitted record", (_label, uid) =>
    assertSucceeds(approve(uid)),
  );

  it.each([
    ['the comptroller (books, but does not approve)', COMP],
    ['the secretary', SEC],
    ['a peer leader with no seat', PEER],
  ])('DENIES %s', (_label, uid) => assertFails(approve(uid)));

  it('DENIES an expired treasurer seat', async () => {
    await env.seat('treasurer', TREAS, { termEndsAt: past() });
    await assertFails(approve(TREAS));
  });

  it('DENIES approvedBy naming someone else', () =>
    assertFails(approve(TREAS, { approvedBy: PRES })));

  it('DENIES an approval that also changes the figures', () =>
    assertFails(approve(TREAS, { totalIncome: 1 })));

  it('DENIES an approval that sets approvedByVote', () =>
    assertFails(approve(TREAS, { approvedByVote: true })));

  it('DENIES approving a draft', async () => {
    await seedRecord({ status: 'draft' });
    await assertFails(approve(TREAS));
  });
});

describe('no self-approval', () => {
  it('DENIES the treasurer approving a record they submitted', async () => {
    await env.seed(`houses/${HOUSE}/financial-records/r1`, record(TREAS, { status: 'submitted' }));
    await assertFails(approve(TREAS));
  });

  it("DENIES the treasurer approving after editing the comptroller's draft", async () => {
    await seedRecord({ lastEditedBy: TREAS });
    await assertFails(approve(TREAS));
    await assertFails(reject(TREAS));
  });

  it('DENIES a manager rejecting a record they submitted', async () => {
    await env.seed(
      `houses/${HOUSE}/financial-records/r1`,
      record(MANAGER, { status: 'submitted' }),
    );
    await assertFails(reject(MANAGER));
  });
});

describe('reject', () => {
  it('ALLOWS the treasurer to reject, naming themselves with a time and reason', () =>
    assertSucceeds(reject(TREAS)));

  it('DENIES a rejection without rejectedBy', () =>
    assertFails(
      updateDoc(recRef(TREAS), { status: 'rejected', rejectedAt: NOW, rejectionReason: 'x' }),
    ));

  it('DENIES rejectedBy naming someone else', () =>
    assertFails(reject(TREAS, { rejectedBy: PRES })));

  it('DENIES the comptroller rejecting', () => assertFails(reject(COMP)));
});

describe('an approved record is immutable', () => {
  beforeEach(() => seedRecord({ status: 'approved', approvedBy: TREAS, approvedAt: NOW }));

  it.each([
    ['the owner edits it', OWNER, { totalIncome: 1, lastEditedBy: OWNER }],
    ['a manager reopens it', MANAGER, { status: 'draft', lastEditedBy: MANAGER }],
    ['the president rejects it', PRES, { status: 'rejected', rejectedBy: PRES, rejectedAt: NOW }],
  ] as const)('DENIES when %s', (_label, uid, data) => assertFails(updateDoc(recRef(uid), data)));
});
