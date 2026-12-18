// assertResidentCapacityAvailable counts the residents living in the houses
// now (an account whose live claims hold the guest claim for the house, found
// through an active guest doc or a house-roles record) plus pending
// invitations, all read in the caller's transaction. The stored
// numberOfGuests counter, which never went down, is not read (OD-2).
// At redeem, the invitation being redeemed holds the slot checked, so it is
// left out of the pending count, and only it (SUB-037).
const mockClaims: Record<string, Record<string, unknown>> = {};
jest.mock('firebase-admin', () => ({
  firestore: () => require('../helpers/memFirestore').memDb,
  auth: () => ({
    getUsers: async (ids: Array<{ uid: string }>) => ({
      users: ids
        .filter(({ uid }) => uid in mockClaims)
        .map(({ uid }) => ({ uid, customClaims: mockClaims[uid] })),
    }),
  }),
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  changeSubscriptionHouses: jest.fn(),
}));

import { mem, memDb } from '../helpers/memFirestore';
import { assertResidentCapacityAvailable } from '../../util/residentCapacity';

const CAP = 10;
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const past = () => new Date(Date.now() - 86_400_000).toISOString();

const invitation = (token: string, extra: Record<string, unknown> = {}) => ({
  token,
  houseId: 'h1',
  role: 'guest',
  expiresAt: future(),
  ...extra,
});
const seedInvitation = (token: string, extra: Record<string, unknown> = {}) =>
  mem.seed(`invitations/${token}`, invitation(token, extra));

/** The owner's plan; `counter` is the old numberOfGuests, which must not matter. */
const seedPlan = (counter = 0) =>
  mem.seed('users/owner', {
    subscriptionMetadata: {
      tier: 'starter',
      maxResidents: CAP,
      houses: { h1: { numberOfGuests: counter } },
    },
  });

/** `n` residents of h1, each with an active guest doc and the guest claim. */
const seedResidents = (n: number, house = 'h1') => {
  for (let i = 0; i < n; i++) {
    const uid = `${house}-r${i}`;
    mem.seed(`guests/g-${uid}`, { houseId: house, userId: uid, status: 'active' });
    mockClaims[uid] = { guest: { [house]: true } };
  }
};

const check = (token?: string) =>
  memDb.runTransaction((tx: FirebaseFirestore.Transaction) =>
    assertResidentCapacityAvailable('owner', 'h1', token, tx),
  );
const refused = (token?: string) =>
  expect(check(token)).rejects.toMatchObject({ code: 'failed-precondition' });

beforeEach(() => {
  mem.reset();
  for (const uid of Object.keys(mockClaims)) delete mockClaims[uid];
});

describe('assertResidentCapacityAvailable counts the residents living there now', () => {
  it('lets a house that was full, and whose residents have all left, invite again', async () => {
    seedPlan(CAP); // the counter still says full
    await expect(check()).resolves.toBeUndefined();
  });

  it('refuses a full house', async () => {
    seedPlan(0); // the counter says empty
    seedResidents(CAP);
    await refused();
  });

  it('admits the last free slot', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    await expect(check()).resolves.toBeUndefined();
  });

  it('does not count a departed resident (inactive doc, guest claim revoked)', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    mem.seed('guests/g-left', { houseId: 'h1', userId: 'left', status: 'discharged' });
    mockClaims.left = {};
    await expect(check()).resolves.toBeUndefined();
  });

  it('does not count an active guest doc whose account holds no guest claim for the house', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    mem.seed('guests/g-ghost', { houseId: 'h1', userId: 'ghost', status: 'active' });
    mockClaims.ghost = { guest: { other: true } };
    await expect(check()).resolves.toBeUndefined();
  });

  it('counts a redeemed resident whose guest doc is not written yet, through the role record', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    mem.seed('house-roles/h1_new', { houseId: 'h1', tier: 'resident' });
    mockClaims.new = { guest: { h1: true } };
    await refused();
  });

  it('counts an account once, though it has a guest doc and a role record', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    mem.seed('house-roles/h1_h1-r0', { houseId: 'h1', tier: 'resident' });
    await expect(check()).resolves.toBeUndefined();
  });

  it('counts residents across every house on the plan', async () => {
    mem.seed('users/owner', {
      subscriptionMetadata: {
        tier: 'starter',
        maxResidents: CAP,
        houses: { h1: { numberOfGuests: 0 }, h2: { numberOfGuests: 0 } },
      },
    });
    seedResidents(5, 'h1');
    seedResidents(5, 'h2');
    await refused();
  });
});

describe('assertResidentCapacityAvailable at redeem', () => {
  it('admits the invitation that fills the cap', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    seedInvitation('T');
    await expect(check('T')).resolves.toBeUndefined();
  });

  it('counts the same invitation when no token is given (createInvitation)', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    seedInvitation('T');
    await refused();
  });

  it('matches an old invitation doc with no token field by its id', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    mem.seed('invitations/T', { ...invitation('T'), token: undefined });
    await expect(check('T')).resolves.toBeUndefined();
  });

  it('still counts every other pending invitation', async () => {
    seedPlan();
    seedResidents(CAP - 1);
    seedInvitation('T');
    seedInvitation('OTHER');
    await refused('T');
  });

  it.each([
    ['expired', { expiresAt: past() }],
    ['already redeemed', { redeemedAt: new Date().toISOString() }],
    ['an admin invitation', { role: 'admin' }],
  ])('leaves the count unchanged when the matching invitation is %s', async (_name, extra) => {
    seedPlan();
    seedResidents(CAP);
    seedInvitation('T', extra);
    await refused('T');
    mem.reset();
    seedPlan();
    seedResidents(CAP - 1);
    seedInvitation('T', extra);
    await expect(check('T')).resolves.toBeUndefined();
    await expect(check()).resolves.toBeUndefined();
  });
});
