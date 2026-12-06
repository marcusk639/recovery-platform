import type { CheckResult } from './assertions';
import type { EvidencePlan } from './plan';
import type { AdminPort } from './ports';

export interface CleanupDeps {
  admin: AdminPort;
  sleep: (ms: number) => Promise<void>;
  /** How long to wait for the house-delete trigger's tombstone. */
  tombstoneWaitMs?: number;
}

const POLL_MS = 5_000;

/** Runs every step even when one fails, and collects what went wrong. */
async function attempt(errors: string[], what: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (err) {
    errors.push(`${what}: ${(err as Error)?.message ?? String(err)}`);
  }
}

/**
 * The house-delete trigger writes houseTombstones/{houseId} some seconds after
 * the delete. Wait for it, then delete it and anything else the house triggers
 * wrote. A tombstone that never shows up is fine (nothing to delete).
 */
async function sweepTriggerDocs(plan: EvidencePlan, deps: CleanupDeps, errors: string[]) {
  const tombstone = plan.triggerDocPaths[0];
  const waitMs = deps.tombstoneWaitMs ?? 60_000;
  for (let waited = 0; waited < waitMs; waited += POLL_MS) {
    if (await deps.admin.docExists(tombstone)) break;
    await deps.sleep(POLL_MS);
  }
  for (const path of plan.triggerDocPaths) {
    await attempt(errors, `delete ${path}`, () => deps.admin.deleteDoc(path));
  }
}

/** What is still on staging after cleanup: object names, doc paths, uids. */
async function leftovers(plan: EvidencePlan, admin: AdminPort): Promise<string[]> {
  const left: string[] = [...(await admin.listPrefix(plan.storagePrefix))];
  for (const path of [...plan.docs.map((d) => d.path), ...plan.triggerDocPaths]) {
    if (await admin.docExists(path)) left.push(path);
  }
  for (const user of plan.users) {
    if (await admin.userExists(user.uid)) left.push(`auth user ${user.uid}`);
  }
  return left;
}

/**
 * Deletes everything the check made: the evidence objects, the seeded docs
 * (disputes first, so the hourly job never sees them), the users, and the
 * docs house triggers wrote. Then reads everything back and reports a row.
 */
export async function cleanUp(plan: EvidencePlan, deps: CleanupDeps): Promise<CheckResult> {
  const errors: string[] = [];
  await attempt(errors, `delete gs://${plan.bucket}/${plan.storagePrefix}`, () =>
    deps.admin.deletePrefix(plan.storagePrefix),
  );
  for (const doc of [...plan.docs].reverse()) {
    await attempt(errors, `delete ${doc.path}`, () => deps.admin.deleteDoc(doc.path));
  }
  for (const user of plan.users) {
    await attempt(errors, `delete user ${user.uid}`, () => deps.admin.deleteUser(user.uid));
  }
  await sweepTriggerDocs(plan, deps, errors);

  let left: string[] = [];
  await attempt(errors, 'read back', async () => {
    left = await leftovers(plan, deps.admin);
  });
  const ok = errors.length === 0 && left.length === 0;
  return {
    check: 'cleanup: users, docs and objects removed',
    expected: 'nothing left',
    actual: ok ? 'nothing left' : [...errors, ...left.map((l) => `left: ${l}`)].join('; '),
    outcome: ok ? 'PASS' : 'FAIL',
  };
}
