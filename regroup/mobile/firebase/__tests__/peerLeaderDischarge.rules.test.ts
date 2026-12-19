/**
 * Firestore Security Rules Tests — peer-leader discharge is a per-house setting (owner decision OD-5)
 *
 * houses/{houseId}.peerLeadersCanDischarge (boolean; absent or false = off) decides
 * whether a peer leader (rank 1) may discharge residents. When it is on they may,
 * exactly as before: plain residents only, never their own record, a peer or staff.
 * The departure class it gates (firestore.rules staffDepartureAllowed): a change of
 * status, moveOutDate or house, a delete, and the guest-archive write the app makes
 * when it removes a resident. Managers and owners (rank >= 2) are not affected.
 * Only rank >= 2 may change the setting. Deleting a guest-archive record is for
 * rank >= 2 only, whatever the setting.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js peerLeaderDischarge"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, deleteField, doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const H = 'houseA';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const seed = (docPath: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), docPath), data));
const STAFF = { admin: { [H]: true }, guest: { [H]: true } };
const db = (uid: string, claims: Record<string, unknown> = STAFF) =>
  testEnv.authenticatedContext(uid, claims).firestore();
const peerLeader = () => db('pl');
const manager = () => db('mgr');
const owner = () => db('owner', { superAdmin: { [H]: true } });
const residentDb = () => db('res', { guest: { [H]: true } });

const house = (extra: Record<string, unknown> = {}) => ({
  id: H,
  name: 'House A',
  ownerId: 'owner',
  superAdminId: 'owner',
  subscriptionStatus: 'active',
  houseType: 'traditional',
  currentCapacity: 4,
  ...extra,
});
const residentDoc = (userId: string, extra: Record<string, unknown> = {}) => ({
  houseId: H,
  userId,
  status: 'active',
  rentOwed: 0,
  choreFees: 0,
  ...extra,
});
const setting = (value: unknown) => seed(`houses/${H}`, house({ peerLeadersCanDischarge: value }));

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-peer-leader-discharge-rules',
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
  await seed(`houses/${H}`, house());
  await seed(`house-roles/${H}_owner`, { tier: 'owner', primary: true });
  await seed(`house-roles/${H}_mgr`, { tier: 'manager' });
  await seed(`house-roles/${H}_pl`, { tier: 'peerLeader' });
  await seed(`house-roles/${H}_pl2`, { tier: 'peerLeader' });
  for (const u of ['mgr', 'pl', 'pl2', 'res']) await seed(`guests/${u}-doc`, residentDoc(u));
});

const discharge = (store: ReturnType<typeof db>, guestDoc = 'res-doc') =>
  updateDoc(doc(store, `guests/${guestDoc}`), {
    status: 'discharged',
    moveOutDate: '2026-12-07',
    dischargeNotes: 'moved out',
  });

describe('a peer leader discharging a resident (dischargeGuest)', () => {
  it('is refused with the setting absent', () => assertFails(discharge(peerLeader())));

  it('is refused with the setting false', async () => {
    await setting(false);
    await assertFails(discharge(peerLeader()));
  });

  it('is refused with a non-boolean truthy setting', async () => {
    await setting('true');
    await assertFails(discharge(peerLeader()));
  });

  it('is allowed with the setting true', async () => {
    await setting(true);
    await assertSucceeds(discharge(peerLeader()));
  });

  it('a moveOutDate alone is refused with the setting off and allowed with it on', async () => {
    await assertFails(
      updateDoc(doc(peerLeader(), 'guests/res-doc'), { moveOutDate: '2026-12-07' }),
    );
    await setting(true);
    await assertSucceeds(
      updateDoc(doc(peerLeader(), 'guests/res-doc'), { moveOutDate: '2026-12-07' }),
    );
  });

  it('re-activating a discharged resident is in the same class (refused with the setting off)', async () => {
    await seed('guests/res-doc', residentDoc('res', { status: 'discharged' }));
    await assertFails(updateDoc(doc(peerLeader(), 'guests/res-doc'), { status: 'active' }));
  });

  it('with the setting on, still never a peer, a manager or their own record', async () => {
    await setting(true);
    await assertFails(discharge(peerLeader(), 'pl2-doc'));
    await assertFails(discharge(peerLeader(), 'mgr-doc'));
    await assertFails(discharge(peerLeader(), 'pl-doc'));
  });

  it('an edit that is not a departure needs no setting', () =>
    assertSucceeds(updateDoc(doc(peerLeader(), 'guests/res-doc'), { firstName: 'R' })));
});

describe('managers and owners are not affected by the setting', () => {
  it('a manager discharges with the setting absent', () => assertSucceeds(discharge(manager())));

  it('a manager discharges with the setting false', async () => {
    await setting(false);
    await assertSucceeds(discharge(manager()));
  });

  it('a manager deletes a resident record and writes its archive with the setting absent', async () => {
    const store = manager();
    const batch = writeBatch(store);
    batch.delete(doc(store, 'guests/res-doc'));
    batch.set(doc(store, 'guest-archive/res-doc'), residentDoc('res'));
    await assertSucceeds(batch.commit());
  });
});

describe('a peer leader removing a resident (deleteGuest: delete + archive + house)', () => {
  const removeResident = () => {
    const store = peerLeader();
    const batch = writeBatch(store);
    batch.delete(doc(store, 'guests/res-doc'));
    batch.set(doc(store, 'guest-archive/res-doc'), residentDoc('res'));
    // This build's deleteGuest frees the bed and leaves the count to the server (M7).
    batch.update(doc(store, `houses/${H}`), { rooms: {} });
    return batch.commit();
  };

  it('is refused with the setting absent', () => assertFails(removeResident()));

  it('is refused with the setting false', async () => {
    await setting(false);
    await assertFails(removeResident());
  });

  it('is allowed with the setting true', async () => {
    await setting(true);
    await assertSucceeds(removeResident());
  });

  it('a delete alone is refused with the setting off', () =>
    assertFails(deleteDoc(doc(peerLeader(), 'guests/res-doc'))));

  it('with the setting on, a resident who owes rent still cannot be deleted', async () => {
    await setting(true);
    await seed('guests/res-doc', residentDoc('res', { rentOwed: 500 }));
    await assertFails(deleteDoc(doc(peerLeader(), 'guests/res-doc')));
  });
});

describe('guest-archive', () => {
  it('a peer leader creating an archive record is refused with the setting off', () =>
    assertFails(setDoc(doc(peerLeader(), 'guest-archive/res-doc'), residentDoc('res'))));

  it('a peer leader creating an archive record is allowed with the setting on', async () => {
    await setting(true);
    await assertSucceeds(setDoc(doc(peerLeader(), 'guest-archive/res-doc'), residentDoc('res')));
  });

  it('a peer leader overwriting an archive record is refused with the setting off', async () => {
    await seed('guest-archive/res-doc', residentDoc('res', { status: 'discharged' }));
    await assertFails(
      setDoc(doc(peerLeader(), 'guest-archive/res-doc'), residentDoc('res', { rentOwed: 0 })),
    );
  });

  it('a peer leader deleting an archive record is refused', async () => {
    await seed('guest-archive/res-doc', residentDoc('res', { status: 'discharged' }));
    await assertFails(deleteDoc(doc(peerLeader(), 'guest-archive/res-doc')));
  });

  it('a peer leader deleting an archive record is refused even with the setting on', async () => {
    await setting(true);
    await seed('guest-archive/res-doc', residentDoc('res', { status: 'discharged' }));
    await assertFails(deleteDoc(doc(peerLeader(), 'guest-archive/res-doc')));
  });

  it('a manager deleting an archive record is allowed', async () => {
    await seed('guest-archive/res-doc', residentDoc('res', { status: 'discharged' }));
    await assertSucceeds(deleteDoc(doc(manager(), 'guest-archive/res-doc')));
  });

  it('a manager creating an archive record needs no setting', () =>
    assertSucceeds(setDoc(doc(manager(), 'guest-archive/res-doc'), residentDoc('res'))));
});

describe('houses/{id}.peerLeadersCanDischarge: who may change it', () => {
  const set = (store: ReturnType<typeof db>, value: unknown) =>
    updateDoc(doc(store, `houses/${H}`), { peerLeadersCanDischarge: value });

  it('a peer leader may not turn it on', () => assertFails(set(peerLeader(), true)));

  it('a peer leader may not turn it off', async () => {
    await setting(true);
    await assertFails(set(peerLeader(), false));
  });

  it('a resident may not set it', () => assertFails(set(residentDb(), true)));

  it('a manager may turn it on', () => assertSucceeds(set(manager(), true)));

  it('a manager may turn it off', async () => {
    await setting(true);
    await assertSucceeds(set(manager(), false));
  });

  it('a manager may remove it (= off)', async () => {
    await setting(true);
    await assertSucceeds(set(manager(), deleteField()));
  });

  it('the owner may turn it on', () => assertSucceeds(set(owner(), true)));

  it('a manager may not set a non-boolean', () => assertFails(set(manager(), 'true')));

  it("a peer leader's whole-house save that leaves it unchanged passes", async () => {
    await setting(true);
    await assertSucceeds(
      updateDoc(doc(peerLeader(), `houses/${H}`), {
        ...house({ peerLeadersCanDischarge: true }),
        name: 'Renamed',
      }),
    );
  });
});
