/**
 * Firestore Security Rules Tests — Oxford vote create allowlist (decision D25)
 *
 * A vote is created by the app (services/oxford/votes.ts createVote, from
 * screens/Oxford/Voting.tsx) open, unpassed and with an empty tally; casting
 * and closing go through castOxfordVote / closeOxfordVote (Admin SDK). Without
 * an allowlist an admin could raw-create a vote already closed and passed
 * (XL-32). Votes still need an Oxford house with a live plan (OD-1a).
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js oxfordVoteCreate"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const H = 'oxfordHouse';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const admin = () => testEnv.authenticatedContext('officer', { admin: { [H]: true } }).firestore();
const voteRef = (id: string) => doc(admin(), `houses/${H}/votes/${id}`);

/** The vote createVote writes for Voting.tsx's form. */
const mobileVote = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  houseId: H,
  topic: 'Approve budget?',
  description: 'Monthly budget',
  type: 'general',
  options: ['yes', 'no', 'abstain'],
  results: {},
  individualVotes: {},
  voterIds: [],
  threshold: 0.8,
  isAnonymous: false,
  passed: false,
  createdAt: '2026-12-07T15:00:00.000Z',
  ...overrides,
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-oxford-vote-create-rules',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8'),
      host: HOST,
      port: Number(PORT),
    },
  });
});
afterAll(() => testEnv.cleanup());
beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), `houses/${H}`), {
      id: H,
      houseType: 'oxford',
      subscriptionStatus: 'active',
    }),
  );
});

describe('the app-shaped create', () => {
  it('allows the vote createVote writes', () =>
    assertSucceeds(setDoc(voteRef('v1'), mobileVote('v1'))));

  it('allows an anonymous vote', () =>
    assertSucceeds(setDoc(voteRef('v2'), mobileVote('v2', { isAnonymous: true }))));

  it('allows a vote linked to a house meeting (meetingId)', () =>
    assertSucceeds(setDoc(voteRef('v3'), mobileVote('v3', { meetingId: 'm1' }))));

  it('allows closedAt explicitly null', () =>
    assertSucceeds(setDoc(voteRef('v4'), mobileVote('v4', { closedAt: null }))));
});

describe('a vote created already decided (XL-32)', () => {
  it('BLOCKS a vote created with closedAt set', () =>
    assertFails(setDoc(voteRef('x1'), mobileVote('x1', { closedAt: '2026-12-07T15:01:00.000Z' }))));

  it('BLOCKS a vote created with passed: true', () =>
    assertFails(setDoc(voteRef('x2'), mobileVote('x2', { passed: true }))));

  it('BLOCKS a vote created closed and passed with a tally', () =>
    assertFails(
      setDoc(
        voteRef('x3'),
        mobileVote('x3', {
          closedAt: '2026-12-07T15:01:00.000Z',
          passed: true,
          results: { yes: 5, no: 0, abstain: 0 },
        }),
      ),
    ));

  it('BLOCKS a pre-filled tally', () =>
    assertFails(setDoc(voteRef('x4'), mobileVote('x4', { results: { yes: 5 } }))));

  it('BLOCKS pre-filled voterIds', () =>
    assertFails(setDoc(voteRef('x5'), mobileVote('x5', { voterIds: ['g1'] }))));

  it('BLOCKS pre-filled individualVotes', () =>
    assertFails(setDoc(voteRef('x6'), mobileVote('x6', { individualVotes: { g1: 'yes' } }))));

  it('BLOCKS a vote with no passed field', async () => {
    const { passed: _omitted, ...noPassed } = mobileVote('x7');
    await assertFails(setDoc(voteRef('x7'), noPassed));
  });
});

describe('only the fields the app writes', () => {
  it('BLOCKS closedBy (a server field)', () =>
    assertFails(setDoc(voteRef('f1'), mobileVote('f1', { closedBy: 'officer' }))));

  it('BLOCKS an unknown field', () =>
    assertFails(setDoc(voteRef('f2'), mobileVote('f2', { outcome: 'passed' }))));

  it('BLOCKS a houseId that is not the path house', () =>
    assertFails(setDoc(voteRef('f3'), mobileVote('f3', { houseId: 'otherHouse' }))));
});
