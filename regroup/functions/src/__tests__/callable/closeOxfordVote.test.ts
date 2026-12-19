// closeOxfordVote (XL-32, D22): a house admin closes an Oxford vote; the
// server stamps closedAt and decides `passed` from the tally and threshold.
const mockClaims: Record<string, Record<string, unknown>> = {};
jest.mock('firebase-admin', () => ({
  firestore: () => require('../helpers/memFirestore').memDb,
  auth: () => ({
    getUser: async (uid: string) => ({ uid, customClaims: mockClaims[uid] ?? {} }),
  }),
}));
jest.mock('../../api/firestore', () => ({
  ...require('../helpers/memFirestore').apiFirestore,
  getHouse: async (id: string) => require('../helpers/memFirestore').mem.get(`houses/${id}`),
}));
const mockEntitlement = jest.fn();
jest.mock('../../util/entitlement', () => ({
  enforceHouseEntitlement: (...a: unknown[]) => mockEntitlement(...a),
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/https', () => ({
  ...jest.requireActual('firebase-functions/v2/https'),
  onCall: (_o: unknown, h?: unknown) => (typeof _o === 'function' ? _o : h),
}));

import { mem } from '../helpers/memFirestore';
import { closeOxfordVote, votePassed } from '../../callable/oxfordVoteClose';

const H = 'house-1';
const VOTE = `houses/${H}/votes/v1`;
const close = (uid: string, data: Record<string, unknown> = { houseId: H, voteId: 'v1' }) =>
  (closeOxfordVote as unknown as Function)({ data, auth: { uid, token: {} } });
const seedVote = (extra: Record<string, unknown> = {}) =>
  // Shaped as mobile createVote (services/oxford/votes.ts) writes it, with a tally.
  mem.seed(VOTE, {
    id: 'v1',
    houseId: H,
    topic: 'Accept a new member',
    description: '',
    type: 'acceptance',
    options: ['yes', 'no', 'abstain'],
    results: { yes: 4, no: 1 },
    individualVotes: {},
    voterIds: ['g1', 'g2', 'g3', 'g4', 'g5'],
    threshold: 0.8,
    isAnonymous: true,
    passed: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mem.reset();
  for (const k of Object.keys(mockClaims)) delete mockClaims[k];
  mem.seed(`houses/${H}`, { id: H, houseType: 'oxford', subscriptionStatus: 'active' });
  mockClaims.owner = { admin: { [H]: true }, superAdmin: { [H]: true } };
  mockClaims.manager = { admin: { [H]: true } };
  mockClaims.resident = { guest: { [H]: true } };
});

describe('closeOxfordVote', () => {
  it('lets a house admin close a vote, stamping closedAt and the computed result', async () => {
    seedVote();
    const out = await close('manager');
    expect(out).toEqual({ passed: true, closedAt: expect.any(String) });
    expect(mem.get(VOTE)).toMatchObject({ passed: true, closedAt: out.closedAt, closedBy: 'manager' });
    expect(Number.isNaN(Date.parse(out.closedAt))).toBe(false);
    expect(mockEntitlement).toHaveBeenCalled();
  });

  it('refuses a resident, leaving the vote open', async () => {
    seedVote();
    await expect(close('resident')).rejects.toMatchObject({ code: 'permission-denied' });
    expect(mem.get(VOTE)?.closedAt).toBeUndefined();
  });

  it("decides from the live claims, not the caller's token", async () => {
    seedVote();
    mockClaims.manager = {}; // revoked since the token was issued
    await expect(
      (closeOxfordVote as unknown as Function)({
        data: { houseId: H, voteId: 'v1' },
        auth: { uid: 'manager', token: { admin: { [H]: true } } },
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses to close a vote twice, keeping the first result', async () => {
    seedVote();
    const first = await close('owner');
    await expect(close('owner')).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(mem.get(VOTE)?.closedAt).toBe(first.closedAt);
  });

  it('refuses a vote that does not exist, and a non-Oxford house', async () => {
    await expect(close('owner')).rejects.toMatchObject({ code: 'not-found' });
    mem.seed(`houses/${H}`, { id: H, houseType: 'traditional' });
    seedVote();
    await expect(close('owner')).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('refuses a vote id that is a path', async () => {
    await expect(close('owner', { houseId: H, voteId: 'v1/x/y' })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('closes a vote nobody voted on as not passed', async () => {
    seedVote({ results: {}, voterIds: [] });
    await expect(close('owner')).resolves.toMatchObject({ passed: false });
    expect(mem.get(VOTE)).toMatchObject({ passed: false, closedAt: expect.any(String) });
  });

  it('fails a vote below its threshold', async () => {
    seedVote({ results: { yes: 3, no: 1, abstain: 1 } });
    await expect(close('owner')).resolves.toMatchObject({ passed: false });
    expect(mem.get(VOTE)?.passed).toBe(false);
  });
});

describe('votePassed', () => {
  it('passes at exactly the threshold and fails just under it', () => {
    expect(votePassed({ yes: 4, no: 1 }, 0.8)).toBe(true);
    expect(votePassed({ yes: 79, no: 21 }, 0.8)).toBe(false);
  });

  it('fails an empty tally', () => {
    expect(votePassed({}, 0.5)).toBe(false);
    expect(votePassed(undefined, 0.5)).toBe(false);
  });

  it('counts abstentions as ballots', () => {
    expect(votePassed({ yes: 1, abstain: 1 }, 0.6)).toBe(false);
  });

  it('uses the default threshold for a missing or out-of-range one', () => {
    expect(votePassed({ yes: 4, no: 1 }, undefined)).toBe(true);
    expect(votePassed({ yes: 3, no: 1 }, 0)).toBe(false);
    expect(votePassed({ yes: 3, no: 1 }, 7)).toBe(false);
  });

  it('never lets a minority pass a vote, whatever threshold its creator stored', () => {
    expect(votePassed({ yes: 1, no: 5 }, 0.0001)).toBe(false);
    expect(votePassed({ yes: 1, no: 1 }, 0.1)).toBe(true); // half is a simple majority
    expect(votePassed({ yes: 2, no: 3 }, 0.3)).toBe(false);
  });

  it.each([NaN, Infinity, -1, '0.5'])('uses the default threshold for %p', (threshold) => {
    expect(votePassed({ yes: 3, no: 1 }, threshold)).toBe(false); // 75% < 80%
    expect(votePassed({ yes: 4, no: 1 }, threshold)).toBe(true);
  });

  it('fails a tally that is not an object', () => {
    expect(votePassed('yes', 0.5)).toBe(false);
    expect(votePassed(null, 0.5)).toBe(false);
  });

  // Parity with mobile's badge: regroup/mobile/src/services/oxford/votes.ts
  // calculateResult, copied verbatim as the oracle (same stored threshold,
  // same denominator: yes over every ballot, abstain included). The app
  // creates every vote with threshold 0.8 (screens/Oxford/Voting.tsx); the
  // server's floor only differs below 0.5, which the app never writes.
  const clientResult = (results: Record<string, number>, threshold: number) => {
    const totalVotes = Object.values(results).reduce((sum, count) => sum + count, 0);
    if (totalVotes === 0) return 'pending';
    const yesRatio = (results['yes'] || 0) / totalVotes;
    return yesRatio >= threshold ? 'passed' : 'failed';
  };
  it.each([
    [{ yes: 4, no: 0, abstain: 1 }, 0.8],
    [{ yes: 3, no: 0, abstain: 1 }, 0.8],
    [{ yes: 8, no: 1, abstain: 1 }, 0.8],
    [{ yes: 7, no: 1, abstain: 2 }, 0.8],
    [{ yes: 2, no: 1, abstain: 1 }, 0.5],
    [{ yes: 1, no: 0, abstain: 2 }, 0.5],
    [{ yes: 0, no: 0, abstain: 3 }, 0.8],
    [{ yes: 5, no: 5 }, 0.5],
    [{ yes: 9, abstain: 1 }, 1],
  ])('agrees with the client badge for %p at threshold %p', (results, threshold) => {
    expect(votePassed(results, threshold)).toBe(clientResult(results, threshold) === 'passed');
  });

  it('ignores non-numeric or negative counts', () => {
    expect(votePassed({ yes: 2, no: 'x', abstain: -5 }, 0.8)).toBe(true);
  });
});
