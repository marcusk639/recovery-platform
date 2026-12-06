import * as admin from 'firebase-admin';
import { PlanTimestamp } from './plan';
import type { AdminPort } from './ports';

export interface ServiceAccountKey {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

function toFirestore(value: unknown): unknown {
  if (value instanceof PlanTimestamp) return admin.firestore.Timestamp.fromMillis(value.ms);
  if (Array.isArray(value)) return value.map(toFirestore);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toFirestore(v)]));
  }
  return value;
}

const isUserNotFound = (err: unknown) =>
  (err as { code?: unknown } | null)?.code === 'auth/user-not-found';

/**
 * An Admin app on its own name, pinned to the key's project and the given
 * bucket. The caller checks `projectId` against regroup-e2e before any write.
 */
export function createAdminPort(
  key: ServiceAccountKey,
  bucketName: string,
): { port: AdminPort; projectId: string } {
  const app = admin.initializeApp(
    {
      credential: admin.credential.cert(key as admin.ServiceAccount),
      projectId: key.project_id,
      storageBucket: bucketName,
    },
    'staging-dispute-evidence',
  );
  const db = app.firestore();
  const auth = app.auth();
  const bucket = app.storage().bucket(bucketName);

  const port: AdminPort = {
    async createUser(uid, email) {
      await auth.createUser({ uid, email, emailVerified: true });
    },
    async setClaims(uid, claims) {
      await auth.setCustomUserClaims(uid, claims);
    },
    createCustomToken: (uid) => auth.createCustomToken(uid),
    async setDoc(path, data) {
      await db.doc(path).set(toFirestore(data) as Record<string, unknown>);
    },
    async deleteDoc(path) {
      await db.doc(path).delete();
    },
    async docExists(path) {
      return (await db.doc(path).get()).exists;
    },
    async deleteUser(uid) {
      try {
        await auth.deleteUser(uid);
      } catch (err) {
        if (!isUserNotFound(err)) throw err;
      }
    },
    async userExists(uid) {
      try {
        await auth.getUser(uid);
        return true;
      } catch (err) {
        if (isUserNotFound(err)) return false;
        throw err;
      }
    },
    async deletePrefix(prefix) {
      await bucket.deleteFiles({ prefix, force: true });
    },
    async listPrefix(prefix) {
      const [files] = await bucket.getFiles({ prefix });
      return files.map((f) => f.name);
    },
  };
  return { port, projectId: String(app.options.projectId ?? '') };
}
