/**
 * D27 (OD-10, 2026-12-18): Oxford officer seats are houses/{h}/officers/{role},
 * one doc per role, assigned by owners and managers only (callerRank >= 2) on
 * an active Oxford plan. A seat given to an account names its guest doc, which
 * must be an active resident of this house with that account, and carries a
 * Timestamp termEndsAt. Name-only seats (onboarding, no account) stay valid.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js oxfordOfficers"
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  COMP,
  GUEST_OF,
  HOUSE,
  MANAGER,
  MEMBER,
  OWNER,
  PEER,
  future,
  seatDoc,
  setupOxfordRulesEnv,
  without,
} from './oxfordRulesHarness';

const env = setupOxfordRulesEnv('demo-d27-officers-rules');
const seatRef = (uid: string, id: string) => doc(env.db(uid), `houses/${HOUSE}/officers/${id}`);
const assign = (uid: string, id: string, data: Record<string, unknown>) =>
  setDoc(seatRef(uid, id), data);

describe('who assigns a seat', () => {
  it('ALLOWS a manager (rank 2) to seat an active resident', () =>
    assertSucceeds(assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP))));

  it('ALLOWS the owner', () =>
    assertSucceeds(assign(OWNER, 'comptroller', seatDoc('comptroller', COMP))));

  it('DENIES a peer leader (rank 1)', () =>
    assertFails(assign(PEER, 'comptroller', seatDoc('comptroller', COMP))));

  it('DENIES a resident, even into their own seat', () =>
    assertFails(assign(COMP, 'comptroller', seatDoc('comptroller', COMP))));

  it('DENIES a manager on a lapsed Oxford plan', async () => {
    await env.seed(`houses/${HOUSE}`, {
      id: HOUSE,
      houseType: 'oxford',
      subscriptionStatus: 'canceled',
    });
    await assertFails(assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP)));
  });
});

describe('the seat document', () => {
  it('DENIES a doc id other than its role (old auto-id writer)', () =>
    assertFails(assign(MANAGER, 'o1', seatDoc('comptroller', COMP))));

  it('DENIES a role that is not one of the four', () =>
    assertFails(
      assign(MANAGER, 'janitor', {
        ...seatDoc('comptroller', COMP),
        role: 'janitor',
        id: 'janitor',
      }),
    ));

  it('DENIES a field outside the allowlist', () =>
    assertFails(
      assign(MANAGER, 'comptroller', { ...seatDoc('comptroller', COMP), canApprove: true }),
    ));

  it('DENIES a houseId that is not this house', () =>
    assertFails(
      assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP, { houseId: 'elsewhere' })),
    ));

  it('ALLOWS a name-only seat with no account (onboarding)', () =>
    assertSucceeds(
      assign(MANAGER, 'president', {
        role: 'president',
        houseId: HOUSE,
        name: 'Pat',
        isActive: true,
      }),
    ));
});

describe('a seat given to an account', () => {
  it('DENIES it without a guestId', () => {
    return assertFails(
      assign(MANAGER, 'comptroller', without(seatDoc('comptroller', COMP), 'guestId')),
    );
  });

  it('DENIES it without termEndsAt, or with a string termEndsAt', async () => {
    await assertFails(
      assign(MANAGER, 'comptroller', without(seatDoc('comptroller', COMP), 'termEndsAt')),
    );
    await assertFails(
      assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP, { termEndsAt: '2027-05-31' })),
    );
  });

  it('DENIES a discharged resident', async () => {
    await env.seed(`guests/${GUEST_OF(COMP)}`, {
      houseId: HOUSE,
      userId: COMP,
      status: 'discharged',
    });
    await assertFails(assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP)));
  });

  it('DENIES a guest doc of another house', async () => {
    await env.seed(`guests/${GUEST_OF(COMP)}`, {
      houseId: 'elsewhere',
      userId: COMP,
      status: 'active',
    });
    await assertFails(assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP)));
  });

  it("DENIES a guest doc that is someone else's", () =>
    assertFails(
      assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP, { guestId: GUEST_OF(MEMBER) })),
    ));

  it('DENIES a guest doc that does not exist', () =>
    assertFails(
      assign(MANAGER, 'comptroller', seatDoc('comptroller', COMP, { guestId: 'g-nobody' })),
    ));
});

describe('renew, remove and read', () => {
  it('ALLOWS a manager to renew a term (new dates and termEndsAt)', async () => {
    await env.seat('comptroller', COMP);
    await assertSucceeds(
      updateDoc(seatRef(MANAGER, 'comptroller'), {
        termStartDate: '2027-05-31',
        termEndDate: '2027-11-27',
        termEndsAt: future(),
      }),
    );
  });

  it('DENIES a peer leader renewing a term', async () => {
    await env.seat('comptroller', COMP);
    await assertFails(updateDoc(seatRef(PEER, 'comptroller'), { termEndsAt: future() }));
  });

  it('ALLOWS a manager to remove a seat, DENIES a peer leader', async () => {
    await env.seat('comptroller', COMP);
    await assertFails(deleteDoc(seatRef(PEER, 'comptroller')));
    await assertSucceeds(deleteDoc(seatRef(MANAGER, 'comptroller')));
  });

  it('ALLOWS any house member to read the roster', async () => {
    await env.seat('comptroller', COMP);
    await assertSucceeds(getDoc(seatRef(MEMBER, 'comptroller')));
  });
});
