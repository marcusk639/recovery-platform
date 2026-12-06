/**
 * What the PR #366 staging check seeds, uploads and calls: pure data, built from
 * a clock and a random source so tests can pin it. Every id starts with
 * `e2e-366-` (the dispute ids with `du_e2e_366_`) and carries the run id, so a
 * left-over is obvious and never collides with real staging data.
 *
 * The rule under test: regroup/mobile/firebase/storage.rules section 9
 * (houses/{houseId}/dispute-evidence/{disputeId}/{fileName}).
 */

export type Actor = 'owner' | 'manager' | 'peerLeader' | 'outsider';

/** A Firestore timestamp in the plan; the Admin port turns it into a Timestamp. */
export class PlanTimestamp {
  constructor(readonly ms: number) {}
}

export interface SeedUser {
  actor: Actor;
  uid: string;
  email: string;
  claims: Record<string, unknown>;
}

export interface SeedDoc {
  path: string;
  data: Record<string, unknown>;
}

export interface UploadCase {
  name: string;
  actor: Actor;
  path: string;
  contentType: string;
  bytes: number;
  expect: 200 | 403;
}

export interface EvidencePlan {
  runId: string;
  houseId: string;
  disputeId: string;
  closedDisputeId: string;
  bucket: string;
  users: SeedUser[];
  docs: SeedDoc[];
  uploads: UploadCase[];
  /** The manager's accepted upload, which the callables attach and list. */
  attachPath: string;
  /** The owner's accepted upload, which the peer leader may not attach. */
  ownerPath: string;
  storagePrefix: string;
  /** Docs that house triggers may write after the seed or the delete. */
  triggerDocPaths: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Stripe's limit on a dispute's combined evidence files; the rule's size cap. */
export const MAX_EVIDENCE_BYTES = 4_500_000;

export function newRunId(now: Date, random: (n: number) => Buffer): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '').slice(0, 14);
  return `${stamp}${random(3).toString('hex')}`;
}

function seedUsers(runId: string, houseId: string): SeedUser[] {
  const user = (actor: Actor, claims: Record<string, unknown>): SeedUser => ({
    actor,
    uid: `e2e-366-${runId}-${actor.toLowerCase()}`,
    email: `e2e-366-${runId}-${actor.toLowerCase()}@rats-e2e.com`,
    claims,
  });
  return [
    user('owner', { superAdmin: { [houseId]: true } }),
    user('manager', { admin: { [houseId]: true } }),
    // The same admin claim as a manager: only the house-roles tier tells them apart.
    user('peerLeader', { admin: { [houseId]: true } }),
    user('outsider', {}),
  ];
}

function seedDocs(
  plan: Pick<EvidencePlan, 'houseId' | 'disputeId' | 'closedDisputeId' | 'runId'>,
  users: SeedUser[],
  nowMs: number,
): SeedDoc[] {
  const uid = (actor: Actor) => users.find((u) => u.actor === actor)!.uid;
  // A rent card dispute Stripe waits on: answered at the earlier of 72 hours
  // before dueBy (day 7) and 5 days after the window opened (day 5), so files
  // are taken for days.
  const dispute = {
    houseId: plan.houseId,
    isRent: true,
    evidenceState: 'pending',
    status: 'needs_response',
    // The record names its payment by paymentIntentId (staffEvidence.ts summarize).
    paymentIntentId: `pi_e2e_366_${plan.runId}`,
    amountCents: 100,
    dueBy: new PlanTimestamp(nowMs + 10 * DAY_MS),
    evidenceWindowStartAt: new PlanTimestamp(nowMs),
    createdAt: new PlanTimestamp(nowMs),
    e2eCheck: 'pr-366-staging-dispute-evidence',
  };
  return [
    {
      path: `houses/${plan.houseId}`,
      data: {
        id: plan.houseId,
        name: `e2e-366 throwaway house ${plan.runId} (deleted by the check)`,
        e2eCheck: 'pr-366-staging-dispute-evidence',
      },
    },
    { path: `house-roles/${plan.houseId}_${uid('manager')}`, data: { tier: 'manager' } },
    { path: `house-roles/${plan.houseId}_${uid('peerLeader')}`, data: { tier: 'peerLeader' } },
    { path: `paymentDisputes/${plan.disputeId}`, data: dispute },
    {
      path: `paymentDisputes/${plan.closedDisputeId}`,
      data: { ...dispute, evidenceState: 'submitted' },
    },
  ];
}

function uploadCases(
  plan: Pick<EvidencePlan, 'houseId' | 'disputeId' | 'closedDisputeId'>,
  hex: (n: number) => string,
): { uploads: UploadCase[]; attachPath: string; ownerPath: string } {
  const folder = `houses/${plan.houseId}/dispute-evidence/${plan.disputeId}`;
  const attachPath = `${folder}/lease-${hex(6)}.pdf`;
  const ownerPath = `${folder}/communication-${hex(6)}.png`;
  const pdf = (name: string, actor: Actor, expect: 200 | 403, path?: string): UploadCase => ({
    name,
    actor,
    path: path ?? `${folder}/other-${hex(6)}.pdf`,
    contentType: 'application/pdf',
    bytes: 64,
    expect,
  });
  const uploads: UploadCase[] = [
    pdf('manager uploads a PDF', 'manager', 200, attachPath),
    {
      name: 'owner uploads a PNG',
      actor: 'owner',
      path: ownerPath,
      contentType: 'image/png',
      bytes: 64,
      expect: 200,
    },
    pdf('peer leader is refused', 'peerLeader', 403),
    pdf('outsider is refused', 'outsider', 403),
    pdf('manager overwrite is refused', 'manager', 403, attachPath),
    { ...pdf('manager text/plain is refused', 'manager', 403), contentType: 'text/plain' },
    { ...pdf('manager oversize is refused', 'manager', 403), bytes: MAX_EVIDENCE_BYTES + 1 },
    pdf('manager bad file name is refused', 'manager', 403, `${folder}/evidence.pdf`),
    pdf(
      'manager into a submitted dispute is refused',
      'manager',
      403,
      `houses/${plan.houseId}/dispute-evidence/${plan.closedDisputeId}/other-${hex(6)}.pdf`,
    ),
  ];
  return { uploads, attachPath, ownerPath };
}

export function buildPlan(now: Date, random: (n: number) => Buffer, bucket: string): EvidencePlan {
  const runId = newRunId(now, random);
  const ids = {
    runId,
    houseId: `e2e-366-${runId}`,
    disputeId: `du_e2e_366_${runId}`,
    closedDisputeId: `du_e2e_366_${runId}_submitted`,
  };
  const users = seedUsers(runId, ids.houseId);
  const hex = (n: number) => random(n).toString('hex');
  return {
    ...ids,
    bucket,
    users,
    docs: seedDocs(ids, users, now.getTime()),
    ...uploadCases(ids, hex),
    storagePrefix: `houses/${ids.houseId}/`,
    triggerDocPaths: [
      `houseTombstones/${ids.houseId}`,
      `house-listings/${ids.houseId}`,
      `rentHouseStates/${ids.houseId}`,
      `house-disputes/${ids.houseId}`,
    ],
  };
}

/** The bytes of an upload: a PDF or PNG header, padded to the case's size. */
export function uploadBody(c: UploadCase): Buffer {
  const header =
    c.contentType === 'image/png'
      ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      : Buffer.from('%PDF-1.4\n%%EOF\n', 'ascii');
  const body = Buffer.alloc(Math.max(c.bytes, header.length));
  header.copy(body);
  return body;
}
