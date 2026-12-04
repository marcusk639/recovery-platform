/**
 * Storage rules for rent dispute evidence (disputes PR 3b):
 * houses/{houseId}/dispute-evidence/{disputeId}/{fileName}.
 *
 * Only the house's money staff (the owner, or an admin whose house-roles tier
 * is owner or manager) may upload, only PDF, JPEG or PNG up to 4.5 MB, and only
 * into the folder of a rent dispute of that house still awaiting its answer.
 * Nobody reads, overwrites or deletes. The rules read house-roles and
 * paymentDisputes from Firestore (cross-service rules), so this suite seeds
 * both through the Firestore emulator under the same project id.
 *
 * Needs the Storage, Firestore and Auth emulators (see jest.config.rules.js).
 * Like storage.rules.test.ts, it tests the ruleset the Storage emulator loaded
 * from firebase.json and never uploads its own.
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { doc, setDoc } from 'firebase/firestore';

// Cross-service rules read Firestore under the emulators' own project (the
// --project of emulators:exec), so this suite uses it for both services. Other
// suites share that Firestore, so it never clears it and its ids are its own.
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'demo-test';
const hostPort = (value: string | undefined, fallback: string) => {
  const [host, port] = (value ?? fallback).split(':');
  return { host, port: Number(port) };
};
const STORAGE = hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1:9199');
const FIRESTORE = hostPort(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');

const HOUSE = 'sde-house1';
const OTHER_HOUSE = 'sde-house2';
const DISPUTE = 'du_sde_pending';
const PATH = `houses/${HOUSE}/dispute-evidence/${DISPUTE}/lease-abc123.pdf`;
const PDF = Buffer.from('%PDF-1.0\n%%EOF\n', 'ascii');
const MAX_BYTES = 4_500_000;

const owner = { sub: 'owner', superAdmin: { [HOUSE]: true } };
const manager = { sub: 'manager', admin: { [HOUSE]: true } };
const peerLeader = { sub: 'peer', admin: { [HOUSE]: true } };
const otherManager = { sub: 'otherManager', admin: { [OTHER_HOUSE]: true } };
const resident = { sub: 'resident', guest: { [HOUSE]: true } };
const demoOwner = { sub: 'demo', superAdmin: { [HOUSE]: true }, demo: true };

let testEnv: RulesTestEnvironment;

async function seed(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `house-roles/${HOUSE}_manager`), { tier: 'manager' });
    await setDoc(doc(db, `house-roles/${HOUSE}_peer`), { tier: 'peerLeader' });
    await setDoc(doc(db, `house-roles/${OTHER_HOUSE}_otherManager`), { tier: 'manager' });
    await setDoc(doc(db, `house-roles/${HOUSE}_demo`), { tier: 'owner' });
    const dispute = { houseId: HOUSE, isRent: true, evidenceState: 'pending' };
    await setDoc(doc(db, `paymentDisputes/${DISPUTE}`), dispute);
    await setDoc(doc(db, 'paymentDisputes/du_sde_submitted'), {
      ...dispute,
      evidenceState: 'submitted',
    });
    await setDoc(doc(db, 'paymentDisputes/du_sde_notrent'), {
      ...dispute,
      isRent: false,
      evidenceState: 'manual',
    });
    await setDoc(doc(db, 'paymentDisputes/du_sde_other_house'), { ...dispute, houseId: OTHER_HOUSE });
  });
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: STORAGE,
    firestore: {
      ...FIRESTORE,
      rules:
        'rules_version = "2"; service cloud.firestore { match /databases/{d}/documents { match /{p=**} { allow read, write: if false; } } }',
    },
  });
  await seed();
});

afterAll(async () => {
  await testEnv.cleanup();
});

afterEach(async () => {
  await testEnv.clearStorage();
});

const upload = (
  token: { sub: string } & Record<string, unknown>,
  path = PATH,
  data: Buffer = PDF,
  contentType = 'application/pdf',
) => {
  const { sub, ...claims } = token;
  const storage = testEnv.authenticatedContext(sub, claims).storage();
  return uploadBytes(ref(storage, path), data, { contentType });
};

const seedFile = (path = PATH) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(), path), PDF, { contentType: 'application/pdf' });
  });

describe('dispute evidence uploads: who', () => {
  it('lets the owner and a manager upload into a pending rent dispute of their house', async () => {
    await assertSucceeds(upload(owner));
    await assertSucceeds(upload(manager, PATH.replace('lease-abc123', 'other-def456')));
  });

  it("refuses a peer leader, a resident, another house's manager and a signed-out caller", async () => {
    await assertFails(upload(peerLeader));
    await assertFails(upload(resident));
    await assertFails(upload(otherManager));
    const anon = testEnv.unauthenticatedContext().storage();
    await assertFails(uploadBytes(ref(anon, PATH), PDF, { contentType: 'application/pdf' }));
  });

  it('refuses the demo account, even as an owner', async () => {
    await assertFails(upload(demoOwner));
  });
});

describe('dispute evidence uploads: which dispute', () => {
  const into = (disputeId: string, house = HOUSE) =>
    `houses/${house}/dispute-evidence/${disputeId}/lease-abc123.pdf`;

  it('refuses a dispute already answered, one that is not rent, and an unknown one', async () => {
    await assertFails(upload(owner, into('du_sde_submitted')));
    await assertFails(upload(owner, into('du_sde_notrent')));
    await assertFails(upload(owner, into('du_sde_missing')));
  });

  it("refuses another house's dispute filed under this house", async () => {
    await assertFails(upload(owner, into('du_sde_other_house')));
  });

  it('refuses a nested path inside the dispute folder', async () => {
    await assertFails(upload(owner, `houses/${HOUSE}/dispute-evidence/${DISPUTE}/a/lease.pdf`));
  });
});

describe('dispute evidence uploads: what', () => {
  it('accepts JPEG and PNG', async () => {
    await assertSucceeds(upload(owner, PATH.replace('.pdf', '.jpg'), PDF, 'image/jpeg'));
    await assertSucceeds(upload(owner, PATH.replace('.pdf', '.png'), PDF, 'image/png'));
  });

  it('refuses other types: HEIC, GIF, Word, plain text', async () => {
    for (const type of ['image/heic', 'image/gif', 'application/msword', 'text/plain']) {
      await assertFails(upload(owner, PATH, PDF, type));
    }
  });

  it('accepts exactly 4.5 MB and refuses a byte more', async () => {
    await assertSucceeds(
      upload(owner, PATH.replace('lease-abc123', 'lease-max'), Buffer.alloc(MAX_BYTES, 1)),
    );
    await assertFails(
      upload(owner, PATH.replace('lease-abc123', 'lease-big'), Buffer.alloc(MAX_BYTES + 1, 1)),
    );
  });
});

describe('dispute evidence files: no reads, overwrites or deletes', () => {
  it('refuses reading a file to everyone, the owner included', async () => {
    await seedFile();
    for (const token of [owner, manager, resident]) {
      const { sub, ...claims } = token;
      await assertFails(
        getDownloadURL(ref(testEnv.authenticatedContext(sub, claims).storage(), PATH)),
      );
    }
  });

  it('refuses overwriting an uploaded file, even by the owner', async () => {
    await seedFile();
    await assertFails(upload(owner));
  });

  it('refuses deleting an uploaded file, even by the owner', async () => {
    await seedFile();
    const storage = testEnv
      .authenticatedContext('owner', { superAdmin: { [HOUSE]: true } })
      .storage();
    await assertFails(deleteObject(ref(storage, PATH)));
  });
});
