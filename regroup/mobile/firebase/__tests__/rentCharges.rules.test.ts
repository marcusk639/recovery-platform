/**
 * Firestore Security Rules Tests — rent settings, rent charges and own-balance edits.
 *
 * The server charges rent from the house's price (functions src/rent/). These rules
 * keep its records server-only, let a manager or above set the price and schedule (a
 * peer leader also owes rent there, owner decision 2026-11-10), let staff set other
 * residents' rates and balances only from a manager up (a peer leader changes nobody's,
 * owner decision 2026-11-10), and stop anyone editing their own.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "npm --prefix .. run test:rules -- rentCharges"
 */

import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ADMIN,
  HOUSE,
  OTHER_RESIDENT,
  OWNER,
  PEER,
  RESIDENT,
  useRentRulesEnv,
} from './rentRulesHarness';

const rules = useRentRulesEnv('demo-rent-charges-rules-test');
const as = rules.as;

describe('houses: rent settings', () => {
  it('an admin sets the weekly price and schedule', () =>
    assertSucceeds(
      updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { rentFrequency: 'weekly', weeklyRent: 175 }),
    ));
  // A peer leader holds the admin claim but also owes rent here (owner decision 2026-11-10).
  it('a peer leader can still edit a house field that is not rent', () =>
    assertSucceeds(updateDoc(doc(as(PEER), `houses/${HOUSE}`), { name: 'Renamed' })));
  it.each([
    ['rentFrequency', 'weekly'],
    ['weeklyRent', 175],
    ['monthlyRent', 800],
  ])('a peer leader cannot set %s', (field, value) =>
    assertFails(updateDoc(doc(as(PEER), `houses/${HOUSE}`), { [field]: value })));
  it('a super admin cannot write rentChargesStartDate', () =>
    assertFails(
      updateDoc(doc(as(OWNER), `houses/${HOUSE}`), { rentChargesStartDate: '2026-11-01' }),
    ));
  it('a plain admin cannot write rentChargesStartedAtMs', () =>
    assertFails(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { rentChargesStartedAtMs: 1 })));
  it('a resident cannot change rentFrequency', () =>
    assertFails(updateDoc(doc(as(RESIDENT), `houses/${HOUSE}`), { rentFrequency: 'weekly' })));
  it("rentFrequency 'daily' is refused", () =>
    assertFails(updateDoc(doc(as(OWNER), `houses/${HOUSE}`), { rentFrequency: 'daily' })));
  it('weeklyRent "175" (a string) is refused', () =>
    assertFails(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { weeklyRent: '175' })));
  it('weeklyRent 17500 is refused', () =>
    assertFails(updateDoc(doc(as(OWNER), `houses/${HOUSE}`), { weeklyRent: 17500 })));
  it('weeklyRent above $2,500 is refused, while monthlyRent 3000 is allowed', async () => {
    await assertFails(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { weeklyRent: 2501 }));
    await assertSucceeds(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { monthlyRent: 3000 }));
  });
  it('a weekly customRent above $2,500 (250000 cents) is refused', () =>
    assertFails(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 250001, frequency: 'weekly' },
      }),
    ));
  it('a negative monthlyRent is refused', () =>
    assertFails(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { monthlyRent: -1 })));
  it('stripeAccountId is still refused for a plain admin', () =>
    assertFails(updateDoc(doc(as(ADMIN), `houses/${HOUSE}`), { stripeAccountId: 'acct_x' })));
});

describe('Oxford houses and the charging-start state', () => {
  const oxford = () =>
    rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'houses/oxford1'), {
        id: 'oxford1',
        houseType: 'oxford',
        rentFrequency: 'both',
      });
    });
  const oxfordAdmin = () =>
    rules.env().authenticatedContext('ox', { superAdmin: { oxford1: true } }).firestore();
  it('an Oxford house admin can still edit the house', async () => {
    await oxford();
    await assertSucceeds(updateDoc(doc(oxfordAdmin(), 'houses/oxford1'), { name: 'Oxford One' }));
  });
  it('an Oxford house cannot be put on a weekly or monthly price schedule', async () => {
    await oxford();
    await assertFails(updateDoc(doc(oxfordAdmin(), 'houses/oxford1'), { rentFrequency: 'weekly' }));
    await assertFails(
      updateDoc(doc(oxfordAdmin(), 'houses/oxford1'), { rentFrequency: 'monthly' }),
    );
  });
  it('a traditional house still can', () =>
    assertSucceeds(updateDoc(doc(as(OWNER), `houses/${HOUSE}`), { rentFrequency: 'monthly' })));
  it("a house's admins can read its charging-start state; nobody writes it", async () => {
    await rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `rentHouseStates/${HOUSE}`), {
        startDate: '2026-11-11',
        startedAtMs: 1,
      });
    });
    await assertSucceeds(getDoc(doc(as(ADMIN), `rentHouseStates/${HOUSE}`)));
    await assertFails(getDoc(doc(as(RESIDENT), `rentHouseStates/${HOUSE}`)));
    await assertFails(
      setDoc(doc(as(OWNER), `rentHouseStates/${HOUSE}`), { startDate: '2026-01-01' }),
    );
  });
});

describe('guests: rates and balances', () => {
  it("an admin sets another resident's customRent {amountCents: 12000, frequency: 'weekly'}", () =>
    assertSucceeds(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 12000, frequency: 'weekly' },
      }),
    ));
  it("an admin clears another resident's customRent", () =>
    assertSucceeds(updateDoc(doc(as(ADMIN), 'guests/gResident'), { customRent: null })));
  it("a manager sets another resident's rentOwed", () =>
    assertSucceeds(updateDoc(doc(as(ADMIN), 'guests/gResident'), { rentOwed: 5000 })));
  // A peer leader also owes rent here, so they change nobody's rate or balance
  // (owner decision 2026-11-10), not only their own.
  it.each([
    ['rentOwed', 5000],
    ['choreFees', 500],
    ['customRent', { amountCents: 0, frequency: 'weekly' }],
    ['rentDueDate', '2030-01-01'],
  ])("a peer leader cannot change another resident's %s", (field, value) =>
    assertFails(updateDoc(doc(as(PEER), 'guests/gResident'), { [field]: value })));
  it('a peer leader can still admit a resident with no balance, rate or due date', () =>
    assertSucceeds(
      setDoc(doc(as(PEER), 'guests/gIntakeByPeer'), {
        houseId: HOUSE,
        status: 'active',
        createdBy: PEER,
        rentOwed: 0,
        choreFees: 0,
      }),
    ));
  it.each([
    ['rentOwed', 5000],
    ['choreFees', 500],
    ['customRent', { amountCents: 0, frequency: 'weekly' }],
    ['rentDueDate', '2030-01-01'],
  ])('a peer leader cannot create a resident record carrying %s', (field, value) =>
    assertFails(
      setDoc(doc(as(PEER), 'guests/gIntakeByPeer'), {
        houseId: HOUSE,
        status: 'active',
        createdBy: PEER,
        [field]: value,
      }),
    ));
  it('a manager can create a resident record with a balance and a rate', () =>
    assertSucceeds(
      setDoc(doc(as(ADMIN), 'guests/gIntakeByManager'), {
        houseId: HOUSE,
        status: 'active',
        createdBy: ADMIN,
        rentOwed: 5000,
        customRent: { amountCents: 12000, frequency: 'weekly' },
      }),
    ));
  it('customRent {amountCents: 12.5, ...} is refused', () =>
    assertFails(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 12.5, frequency: 'weekly' },
      }),
    ));
  it('customRent with an unknown schedule or extra key is refused', async () => {
    await assertFails(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 100, frequency: 'both' },
      }),
    );
    await assertFails(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 100, frequency: 'weekly', note: 'x' },
      }),
    );
  });
  it('a peer leader cannot lower their own rentOwed', () =>
    assertFails(updateDoc(doc(as(PEER), 'guests/gPeer'), { rentOwed: 0 })));
  it('a peer leader cannot lower their own choreFees', () =>
    assertFails(updateDoc(doc(as(PEER), 'guests/gPeer'), { choreFees: -100 })));
  it('a peer leader cannot set their own customRent', () =>
    assertFails(
      updateDoc(doc(as(PEER), 'guests/gPeer'), {
        customRent: { amountCents: 0, frequency: 'weekly' },
      }),
    ));
  it.each([
    ['moveInDate', '2030-01-01'],
    ['importedAt', '2030-01-01T00:00:00.000Z'],
    ['rentDueDate', '2030-01-01'],
  ])(
    'a peer leader cannot change their own %s (it decides what they are charged)',
    (field, value) => assertFails(updateDoc(doc(as(PEER), 'guests/gPeer'), { [field]: value })),
  );
  it("an admin can still set another resident's moveInDate", () =>
    assertSucceeds(updateDoc(doc(as(PEER), 'guests/gResident'), { moveInDate: '2026-11-18' })));
  it('customRent above $10,000 (1000000 cents) is refused', () =>
    assertFails(
      updateDoc(doc(as(ADMIN), 'guests/gResident'), {
        customRent: { amountCents: 1000001, frequency: 'monthly' },
      }),
    ));
  it('a peer leader can still edit their own phoneNumber', () =>
    assertSucceeds(updateDoc(doc(as(PEER), 'guests/gPeer'), { phoneNumber: '5550100' })));
  it('a resident cannot write their own customRent', () =>
    assertFails(
      updateDoc(doc(as(RESIDENT), 'guests/gResident'), {
        customRent: { amountCents: 0, frequency: 'weekly' },
      }),
    ));
  describe('a self-created resident record', () => {
    // A valid invitation, so customRent is the only thing that can refuse the create.
    beforeEach(() =>
      rules.env().withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `admission-tickets/newcomer_${HOUSE}`), {
          role: 'guest',
          initialPhase: '',
          used: false,
          expiresAt: Timestamp.fromMillis(Date.now() + 86400000),
        });
      }));
    const record = { userId: 'newcomer', houseId: HOUSE, status: 'active' };
    it('is allowed with a valid invitation', () =>
      assertSucceeds(setDoc(doc(as('newcomer'), 'guests/gNew'), record)));
    it('may not carry customRent', () =>
      assertFails(
        setDoc(doc(as('newcomer'), 'guests/gNew'), {
          ...record,
          customRent: { amountCents: 0, frequency: 'weekly' },
        }),
      ));
  });
  it('no client may change rentLinkedTo', async () => {
    await assertFails(updateDoc(doc(as(OWNER), 'guests/gResident'), { rentLinkedTo: 'gOther' }));
    await assertFails(updateDoc(doc(as(ADMIN), 'guests/gResident'), { rentLinkedTo: 'gOther' }));
  });
  it('a staff-created record must name the caller as intakeCompletedBy', async () => {
    await assertFails(
      setDoc(doc(as(ADMIN), 'guests/gIntake2'), {
        houseId: HOUSE,
        status: 'active',
        intakeCompletedBy: 'someoneElse',
      }),
    );
    await assertSucceeds(
      setDoc(doc(as(ADMIN), 'guests/gIntake3'), {
        houseId: HOUSE,
        status: 'active',
        intakeCompletedBy: ADMIN,
      }),
    );
  });
  it('an admin-created record may not carry rentLinkedTo', () =>
    assertFails(
      setDoc(doc(as(ADMIN), 'guests/gIntake'), {
        houseId: HOUSE,
        status: 'active',
        createdBy: ADMIN,
        rentLinkedTo: 'gResident',
      }),
    ));
});

describe('rentCharges', () => {
  it('a resident reads their own rentCharges doc', () =>
    assertSucceeds(getDoc(doc(as(RESIDENT), 'rentCharges/gResident_2026-11-18'))));
  it("a resident cannot read another resident's rentCharges doc in the same house", () =>
    assertFails(getDoc(doc(as(RESIDENT), 'rentCharges/gOther_2026-11-18'))));
  it('an admin reads any rentCharges doc in the house', () =>
    assertSucceeds(getDoc(doc(as(ADMIN), 'rentCharges/gOther_2026-11-18'))));
  // Owner decision 2026-11-26: charges are read like payments, house rank >= 2. A peer
  // leader holds the admin claim but also owes rent here, so they read only their own.
  it("an owner reads any resident's charge", () =>
    assertSucceeds(getDoc(doc(as(OWNER), 'rentCharges/gOther_2026-11-18'))));
  it("a peer leader cannot read another resident's charge", () =>
    assertFails(getDoc(doc(as(PEER), 'rentCharges/gOther_2026-11-18'))));
  it('a peer leader reads their own charge', () =>
    assertSucceeds(getDoc(doc(as(PEER), 'rentCharges/gPeer_2026-11-18'))));
  it('no client may write rentCharges', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'rentCharges/gResident_2026-11-25'), {
        guestId: 'gResident',
        houseId: HOUSE,
        amountCents: 1,
      }),
    );
    await assertFails(
      updateDoc(doc(as(ADMIN), 'rentCharges/gResident_2026-11-18'), { amountCents: 0 }),
    );
    await assertFails(deleteDoc(doc(as(OWNER), 'rentCharges/gResident_2026-11-18')));
  });
});

// The resident's history lists their charges (services/rentCharges listGuestCharges).
// Rules aren't filters: a list is allowed only when the query itself proves every
// result readable, so a resident must ask by houseId and their own guestUserId.
describe('rentCharges: listing a history', () => {
  const charges = (uid: string) => collection(as(uid), 'rentCharges');
  it('a resident lists their own charges by house and their own account', () =>
    assertSucceeds(
      getDocs(query(charges(RESIDENT), where('houseId', '==', HOUSE), where('guestUserId', '==', RESIDENT))),
    ));
  it("a resident cannot list another resident's charges", async () => {
    await assertFails(
      getDocs(
        query(charges(RESIDENT), where('houseId', '==', HOUSE), where('guestUserId', '==', OTHER_RESIDENT)),
      ),
    );
    await assertFails(
      getDocs(query(charges(RESIDENT), where('houseId', '==', HOUSE), where('guestId', '==', 'gOther'))),
    );
  });
  it("a resident cannot list the whole house's charges", () =>
    assertFails(getDocs(query(charges(RESIDENT), where('houseId', '==', HOUSE)))));
  it("a manager lists one resident's charges by house and guest record", () =>
    assertSucceeds(
      getDocs(query(charges(ADMIN), where('houseId', '==', HOUSE), where('guestId', '==', 'gOther'))),
    ));
  it("a peer leader cannot list another resident's charges, or the house's", async () => {
    await assertFails(
      getDocs(query(charges(PEER), where('houseId', '==', HOUSE), where('guestId', '==', 'gOther'))),
    );
    await assertFails(getDocs(query(charges(PEER), where('houseId', '==', HOUSE))));
  });
  it('a peer leader lists their own charges by account', () =>
    assertSucceeds(
      getDocs(query(charges(PEER), where('houseId', '==', HOUSE), where('guestUserId', '==', PEER))),
    ));
});

describe('rentAccounts and config', () => {
  it('no client may read or write rentAccounts or config', async () => {
    await assertFails(getDoc(doc(as(OWNER), 'rentAccounts/gResident')));
    await assertFails(getDoc(doc(as(RESIDENT), 'rentAccounts/gResident')));
    await assertFails(
      setDoc(doc(as(OWNER), 'rentAccounts/gResident'), { chargedThrough: '2027-01-01' }),
    );
    await assertFails(getDoc(doc(as(OWNER), 'config/rentCharges')));
    await assertFails(getDoc(doc(as(OWNER), 'rentChargeReversals/r1')));
    await assertFails(setDoc(doc(as(OWNER), 'rentChargeReversals/r1'), { amountCents: 1 }));
    await assertFails(setDoc(doc(as(OWNER), 'config/rentCharges'), { paused: true }));
  });
});

// Below a manager, a resident record can be deleted only when it owes nothing (owner
// decision 2026-11-10): deleting one that owes rent or chore fees, then re-creating the
// resident without it, would clear what they owe. A manager deletes the rest.
describe('guests: deleting a resident record', () => {
  const owing = (o: Record<string, unknown>) =>
    rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'guests/gResident'), {
        userId: RESIDENT,
        houseId: HOUSE,
        status: 'active',
        rentOwed: 0,
        choreFees: 0,
        ...o,
      });
    });
  const recreate = (who: string, id: string) =>
    setDoc(doc(as(who), `guests/${id}`), {
      userId: RESIDENT,
      houseId: HOUSE,
      status: 'active',
      createdBy: who,
      rentOwed: 0,
      choreFees: 0,
    });

  it('a peer leader cannot delete a resident record that owes rent', async () => {
    await owing({ rentOwed: 20000 });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader cannot delete a resident record that owes chore fees', async () => {
    await owing({ choreFees: 500 });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader cannot delete a resident record whose balance is not a number', async () => {
    await owing({ rentOwed: '350' });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader can delete a resident record that owes nothing', async () => {
    // OD-5: rank-1 departures need the house's peerLeadersCanDischarge setting.
    await rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `houses/${HOUSE}`),
        { peerLeadersCanDischarge: true },
        { merge: true },
      );
    });
    await owing({});
    await assertSucceeds(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader cannot clear a balance by re-creating the record under its id', async () => {
    await owing({ rentOwed: 20000 });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
    await assertFails(recreate(PEER, 'gResident'));
  });

  it('a peer leader cannot clear a balance by making a new record and deleting the old one', async () => {
    await owing({ rentOwed: 20000 });
    // A new intake record is an ordinary admission; it's removing the old one that's refused.
    await assertSucceeds(recreate(PEER, 'gResidentAgain'));
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader cannot delete a resident record with a rate a manager set', async () => {
    // Re-created, it would lose the rate (rentMoneyOnCreateByManager forces none), a rate
    // change below a manager.
    await owing({ customRent: { amountCents: 12000, frequency: 'weekly' } });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader can delete a resident record paid in full across rent and chore fees', async () => {
    // OD-5: rank-1 departures need the house's peerLeadersCanDischarge setting.
    await rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `houses/${HOUSE}`),
        { peerLeadersCanDischarge: true },
        { merge: true },
      );
    });
    // A payment comes off rentOwed only, so paying both leaves rent -$50 and chore fees $50.
    await owing({ rentOwed: -5000, choreFees: 5000 });
    await assertSucceeds(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a peer leader cannot delete a resident record holding a credit', async () => {
    // The house owes the resident: a manager settles it.
    await owing({ rentOwed: -5000 });
    await assertFails(deleteDoc(doc(as(PEER), 'guests/gResident')));
  });

  it('a manager can delete a resident record that owes rent', async () => {
    await owing({ rentOwed: 20000 });
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'guests/gResident')));
  });

  it('a manager can delete and re-create a resident record', async () => {
    await owing({ rentOwed: 20000 });
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'guests/gResident')));
    await assertSucceeds(recreate(ADMIN, 'gResident'));
  });
});

// Moving a record to a house where the caller ranks higher, then changing its money there,
// would get around rentMoneyByManager, which reads the house the record is in at each write.
describe('guests: moving a resident to another house', () => {
  const OTHER_HOUSE = 'houseB';
  const inBoth = (uid: string) =>
    rules
      .env()
      .authenticatedContext(uid, { admin: { [HOUSE]: true, [OTHER_HOUSE]: true }, guest: { [HOUSE]: true } })
      .firestore();
  const owing = (o: Record<string, unknown>) =>
    rules.env().withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `houses/${OTHER_HOUSE}`), { id: OTHER_HOUSE, rentFrequency: 'weekly' });
      // The peer leader of HOUSE manages the other house.
      await setDoc(doc(db, `house-roles/${OTHER_HOUSE}_${PEER}`), { tier: 'manager' });
      await setDoc(doc(db, `house-roles/${OTHER_HOUSE}_${ADMIN}`), { tier: 'manager' });
      await setDoc(doc(db, 'guests/gResident'), {
        userId: RESIDENT,
        houseId: HOUSE,
        status: 'active',
        rentOwed: 0,
        choreFees: 0,
        ...o,
      });
    });

  it('a peer leader who manages the other house cannot move a resident who owes rent there', async () => {
    await owing({ rentOwed: 20000 });
    await assertFails(updateDoc(doc(inBoth(PEER), 'guests/gResident'), { houseId: OTHER_HOUSE }));
  });

  it('nor one with a rate a manager set', async () => {
    await owing({ customRent: { amountCents: 12000, frequency: 'weekly' } });
    await assertFails(updateDoc(doc(inBoth(PEER), 'guests/gResident'), { houseId: OTHER_HOUSE }));
  });

  it('a peer leader can move a resident who owes nothing', async () => {
    // OD-5: rank-1 departures need the house's peerLeadersCanDischarge setting.
    await rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `houses/${HOUSE}`),
        { peerLeadersCanDischarge: true },
        { merge: true },
      );
    });
    await owing({});
    await assertSucceeds(updateDoc(doc(inBoth(PEER), 'guests/gResident'), { houseId: OTHER_HOUSE }));
  });

  it('a manager can move a resident who owes rent', async () => {
    await owing({ rentOwed: 20000 });
    await assertSucceeds(updateDoc(doc(inBoth(ADMIN), 'guests/gResident'), { houseId: OTHER_HOUSE }));
  });
});

// ownMoneyUnchanged on its own: a manager also passes rentMoneyByManager, so only the
// own-record guard can refuse these.
describe('guests: a manager who is also a resident', () => {
  beforeEach(() =>
    rules.env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'guests/gManager'), {
        userId: ADMIN,
        houseId: HOUSE,
        firstName: 'Test',
        status: 'active',
        rentOwed: 20000,
        choreFees: 500,
        phoneNumber: '',
      });
    }));

  it.each([
    ['rentOwed', 0],
    ['choreFees', 0],
    ['customRent', { amountCents: 0, frequency: 'weekly' }],
    ['rentDueDate', '2030-01-01'],
  ])('cannot change their own %s', (field, value) =>
    assertFails(updateDoc(doc(as(ADMIN), 'guests/gManager'), { [field]: value })));

  it('can still edit their own phoneNumber', () =>
    assertSucceeds(updateDoc(doc(as(ADMIN), 'guests/gManager'), { phoneNumber: '5550100' })));
});
