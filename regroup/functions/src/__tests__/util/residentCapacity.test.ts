// assertResidentCapacityAvailable at redeem: the invitation being redeemed
// holds the slot checked, so it is left out of the pending count, and only it
// (SUB-037). Leaving it out is a no-op when it isn't pending anyway.
const mockGetUser = jest.fn();
const mockGetInvitationsForHouse = jest.fn();

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../api/firestore', () => ({
  getUser: (...args: unknown[]) => mockGetUser(...args),
  getInvitationsForHouse: (...args: unknown[]) => mockGetInvitationsForHouse(...args),
  houseCollection: { doc: jest.fn() },
}));
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  changeSubscriptionHouses: jest.fn(),
}));

import { assertResidentCapacityAvailable } from '../../util/residentCapacity';

const CAP = 10;
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const past = () => new Date(Date.now() - 86_400_000).toISOString();

// Shaped as getInvitationsForHouse returns them: the doc id plus its fields.
const invitation = (token: string, extra: Record<string, unknown> = {}) => ({
  id: token,
  token,
  houseId: 'h1',
  role: 'guest',
  expiresAt: future(),
  ...extra,
});

const withOccupied = (residents: number) =>
  mockGetUser.mockResolvedValue({
    subscriptionMetadata: {
      tier: 'starter',
      maxResidents: CAP,
      houses: { h1: { numberOfGuests: residents } },
    },
  });

const check = (token?: string) => assertResidentCapacityAvailable('owner', 'h1', token);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('assertResidentCapacityAvailable at redeem', () => {
  it('admits the invitation that fills the cap', async () => {
    withOccupied(CAP - 1);
    mockGetInvitationsForHouse.mockResolvedValue([invitation('T')]);
    await expect(check('T')).resolves.toBeUndefined();
  });

  it('counts the same invitation when no token is given (createInvitation)', async () => {
    withOccupied(CAP - 1);
    mockGetInvitationsForHouse.mockResolvedValue([invitation('T')]);
    await expect(check()).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('matches an old invitation doc with no token field by its id', async () => {
    withOccupied(CAP - 1);
    mockGetInvitationsForHouse.mockResolvedValue([{ ...invitation('T'), token: undefined }]);
    await expect(check('T')).resolves.toBeUndefined();
  });

  it('still counts every other pending invitation', async () => {
    withOccupied(CAP - 1);
    mockGetInvitationsForHouse.mockResolvedValue([invitation('T'), invitation('OTHER')]);
    await expect(check('T')).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it.each([
    ['expired', { expiresAt: past() }],
    ['already redeemed', { redeemedAt: new Date().toISOString() }],
    ['an admin invitation', { role: 'admin' }],
  ])('leaves the count unchanged when the matching invitation is %s', async (_name, extra) => {
    withOccupied(CAP);
    mockGetInvitationsForHouse.mockResolvedValue([invitation('T', extra)]);
    await expect(check('T')).rejects.toMatchObject({ code: 'failed-precondition' });
    withOccupied(CAP - 1);
    await expect(check('T')).resolves.toBeUndefined();
    await expect(check()).resolves.toBeUndefined();
  });
});
