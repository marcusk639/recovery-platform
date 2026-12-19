/**
 * D27 (OD-10, 2026-12-18): who keeps an Oxford house's books. Creating and
 * editing houses/{h}/financial-records needs an active Oxford plan and
 * canKeepBooks: an owner or manager (callerRank >= 2), or the holder of the
 * comptroller, treasurer or president seat (officers/{role}: active, this
 * account, term not ended, still a member of the house). Approval and
 * rejection are in oxfordFinanceApprove.rules.test.ts.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js oxfordFinance"
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  COMP,
  HOUSE,
  MANAGER,
  MEMBER,
  OWNER,
  PEER,
  PRES,
  SEC,
  TREAS,
  future,
  past,
  record,
  seatDoc,
  setupOxfordRulesEnv,
  without,
} from './oxfordRulesHarness';

const env = setupOxfordRulesEnv('demo-d27-finance-write-rules');
const recRef = (uid: string, id = 'r1') =>
  doc(env.db(uid), `houses/${HOUSE}/financial-records/${id}`);

const create = (uid: string, extra: Record<string, unknown> = {}) =>
  setDoc(recRef(uid), record(uid, extra));

describe('create: who keeps the books', () => {
  it.each([
    ['comptroller', COMP],
    ['treasurer', TREAS],
    ['president', PRES],
  ] as const)('ALLOWS the %s seat holder', async (role, uid) => {
    await env.seat(role, uid);
    await assertSucceeds(create(uid));
  });

  it('ALLOWS a manager and the owner with no seat', async () => {
    await assertSucceeds(create(MANAGER));
    await assertSucceeds(setDoc(recRef(OWNER, 'r2'), record(OWNER, { id: 'r2' })));
  });

  it('DENIES the secretary seat holder', async () => {
    await env.seat('secretary', SEC);
    await assertFails(create(SEC));
  });

  it('DENIES a resident with no seat', () => assertFails(create(MEMBER)));

  it('DENIES a peer leader without a seat, ALLOWS one holding the comptroller seat', async () => {
    await assertFails(create(PEER));
    await env.seat('comptroller', PEER);
    await assertSucceeds(create(PEER));
  });

  it('DENIES a manager on a lapsed Oxford plan', async () => {
    await env.seed(`houses/${HOUSE}`, {
      id: HOUSE,
      houseType: 'oxford',
      subscriptionStatus: 'canceled',
    });
    await assertFails(create(MANAGER));
  });
});

describe('create: which seats count', () => {
  it('DENIES an expired seat, ALLOWS it again once renewed', async () => {
    await env.seat('comptroller', COMP, { termEndsAt: past() });
    await assertFails(create(COMP));
    await env.seat('comptroller', COMP, { termEndsAt: future() });
    await assertSucceeds(create(COMP));
  });

  it('DENIES an inactive seat, and a seat with no termEndsAt', async () => {
    await env.seat('comptroller', COMP, { isActive: false });
    await assertFails(create(COMP));
    await env.seed(
      `houses/${HOUSE}/officers/comptroller`,
      without(seatDoc('comptroller', COMP), 'termEndsAt'),
    );
    await assertFails(create(COMP));
  });

  it('DENIES a holder of an old auto-id officer doc (it is not a seat)', async () => {
    await env.seed(
      `houses/${HOUSE}/officers/abc123`,
      seatDoc('comptroller', COMP, { id: 'abc123' }),
    );
    await assertFails(create(COMP));
  });

  it('DENIES a seat holder who no longer holds a claim for the house', async () => {
    await env.seat('comptroller', COMP);
    await assertFails(
      setDoc(doc(env.noClaims(COMP), `houses/${HOUSE}/financial-records/r1`), record(COMP)),
    );
  });
});

describe('create: the document', () => {
  beforeEach(() => env.seat('comptroller', COMP));

  it.each([
    ['submittedBy is someone else', { submittedBy: TREAS }],
    ['lastEditedBy is someone else', { lastEditedBy: TREAS }],
    ['approvedByVote is true', { approvedByVote: true }],
    ['status is approved', { status: 'approved' }],
    ['it carries approvedBy', { approvedBy: COMP, approvedAt: '2026-12-14' }],
    ['it carries rejectedBy', { rejectedBy: TREAS }],
    ['houseId is another house', { houseId: 'elsewhere' }],
    ['a field is outside the allowlist', { canApprove: true }],
  ])('DENIES a create where %s', (_label, extra) => assertFails(create(COMP, extra)));

  it('ALLOWS a create straight to submitted', () =>
    assertSucceeds(create(COMP, { status: 'submitted' })));
});

describe('edit and submit', () => {
  beforeEach(async () => {
    await env.seat('comptroller', COMP);
    await env.seat('treasurer', TREAS);
    await env.seed(`houses/${HOUSE}/financial-records/r1`, record(COMP));
  });

  it('ALLOWS the comptroller to edit and then submit their draft', async () => {
    await assertSucceeds(updateDoc(recRef(COMP), { totalExpenses: 1000, lastEditedBy: COMP }));
    await assertSucceeds(updateDoc(recRef(COMP), { status: 'submitted', submittedBy: COMP }));
  });

  it("ALLOWS the treasurer to edit the comptroller's draft, naming themselves", () =>
    assertSucceeds(updateDoc(recRef(TREAS), { totalExpenses: 1000, lastEditedBy: TREAS })));

  it('DENIES an edit that does not name the editor in lastEditedBy', () =>
    assertFails(updateDoc(recRef(TREAS), { totalExpenses: 1000 })));

  it('DENIES a submit that names someone else as submitter', () =>
    assertFails(
      updateDoc(recRef(TREAS), { status: 'submitted', submittedBy: COMP, lastEditedBy: TREAS }),
    ));

  it('DENIES an edit that sets approvedByVote', () =>
    assertFails(updateDoc(recRef(COMP), { approvedByVote: true, lastEditedBy: COMP })));

  it('DENIES a resident with no seat editing', () =>
    assertFails(updateDoc(recRef(MEMBER), { totalExpenses: 1, lastEditedBy: MEMBER })));

  it('DENIES editing a submitted record', async () => {
    await env.seed(`houses/${HOUSE}/financial-records/r1`, record(COMP, { status: 'submitted' }));
    await assertFails(updateDoc(recRef(COMP), { totalExpenses: 1, lastEditedBy: COMP }));
  });

  it('ALLOWS a rejected record to be corrected and resubmitted', async () => {
    await env.seed(
      `houses/${HOUSE}/financial-records/r1`,
      record(COMP, {
        status: 'rejected',
        rejectedBy: TREAS,
        rejectedAt: '2026-12-15',
        rejectionReason: 'x',
      }),
    );
    await assertSucceeds(
      updateDoc(recRef(COMP), {
        totalExpenses: 1,
        status: 'submitted',
        submittedBy: COMP,
        lastEditedBy: COMP,
      }),
    );
  });

  it('DENIES deleting a record, even by the owner', async () => {
    await assertFails(deleteDoc(recRef(OWNER)));
  });
});
