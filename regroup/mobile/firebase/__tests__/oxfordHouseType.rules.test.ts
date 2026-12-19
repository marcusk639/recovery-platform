/**
 * Firestore Security Rules Tests — houseOxfordActive() reads houseType (owner decision OD-1a)
 *
 * Officer, business-meeting and vote writes need an Oxford house with an
 * active or trialing plan. "Oxford house" is the server-only houseType
 * ('oxford', set by createHouses and setOxfordEnabled), no longer
 * house.oxfordEnabled, which no server code writes (only the emulator e2e
 * seed did), so every real Oxford house was refused.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js oxfordHouseType"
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

const PROJECT_ID = 'rats-oxford-house-type-rules-test';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');

const HOUSE = 'house1';
const ADMIN_UID = 'officerAdmin';
const GUEST_UID = 'member';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(RULES_PATH, 'utf8'), host: HOST, port: Number(PORT) },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const seedHouse = (data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `houses/${HOUSE}`), { id: HOUSE, name: 'House', ...data });
    // D27: seats are assigned by owners and managers (callerRank >= 2).
    await setDoc(doc(ctx.firestore(), `house-roles/${HOUSE}_${ADMIN_UID}`), { tier: 'manager' });
  });

const admin = () =>
  testEnv.authenticatedContext(ADMIN_UID, { admin: { [HOUSE]: true } }).firestore();
const member = () =>
  testEnv.authenticatedContext(GUEST_UID, { guest: { [HOUSE]: true } }).firestore();

// D27: a seat is officers/{role}; a name-only seat (as onboarding writes it)
// needs no guest doc, so this isolates the Oxford-plan gate.
const officerWrite = () =>
  setDoc(doc(admin(), `houses/${HOUSE}/officers/president`), {
    role: 'president',
    houseId: HOUSE,
    name: 'President',
    isActive: true,
  });
const meetingWrite = () =>
  setDoc(doc(member(), `houses/${HOUSE}/business-meetings/m1`), {
    date: '2026-12-07',
    createdBy: GUEST_UID,
  });
const voteCreate = () =>
  // The app's createVote shape (D25 allowlist).
  setDoc(doc(admin(), `houses/${HOUSE}/votes/v1`), {
    id: 'v1',
    houseId: HOUSE,
    topic: 'Approve budget?',
    description: '',
    type: 'general',
    options: ['yes', 'no', 'abstain'],
    results: {},
    individualVotes: {},
    voterIds: [],
    threshold: 0.8,
    isAnonymous: false,
    passed: false,
    createdAt: '2026-12-07T15:00:00.000Z',
  });

describe('an Oxford house (houseType oxford) with an active plan', () => {
  beforeEach(() => seedHouse({ houseType: 'oxford', subscriptionStatus: 'active' }));

  it('allows an officer write', () => assertSucceeds(officerWrite()));
  // D27: the old writer's auto-id officer doc is no seat, plan or no plan.
  it('refuses an old auto-id officer write', () =>
    assertFails(
      setDoc(doc(admin(), `houses/${HOUSE}/officers/o1`), {
        role: 'president',
        houseId: HOUSE,
        name: 'President',
        isActive: true,
      }),
    ));
  it('allows a member business-meeting write', () => assertSucceeds(meetingWrite()));
  it('allows an admin vote create', () => assertSucceeds(voteCreate()));
});

describe('an Oxford house on a trial', () => {
  beforeEach(() => seedHouse({ houseType: 'oxford', subscriptionStatus: 'trialing' }));

  it('allows an officer write', () => assertSucceeds(officerWrite()));
});

describe('a non-Oxford house (houseType traditional) with an active plan', () => {
  beforeEach(() => seedHouse({ houseType: 'traditional', subscriptionStatus: 'active' }));

  it('refuses an officer write', () => assertFails(officerWrite()));
  it('refuses a member business-meeting write', () => assertFails(meetingWrite()));
  it('refuses an admin vote create', () => assertFails(voteCreate()));
});

describe('oxfordEnabled no longer counts', () => {
  it('refuses a traditional house carrying a legacy oxfordEnabled: true', async () => {
    await seedHouse({
      houseType: 'traditional',
      subscriptionStatus: 'active',
      oxfordEnabled: true,
    });
    await assertFails(officerWrite());
  });

  it('refuses a house with no houseType, even with oxfordEnabled: true', async () => {
    await seedHouse({ subscriptionStatus: 'active', oxfordEnabled: true });
    await assertFails(officerWrite());
  });
});

describe('an Oxford house without a live plan', () => {
  it('refuses when the subscription is past_due', async () => {
    await seedHouse({ houseType: 'oxford', subscriptionStatus: 'past_due' });
    await assertFails(officerWrite());
  });

  it('refuses when there is no subscriptionStatus', async () => {
    await seedHouse({ houseType: 'oxford' });
    await assertFails(meetingWrite());
  });
});
