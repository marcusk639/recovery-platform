import { STAGING_PROJECT_ID, tokenAudience } from '../stagingOperator/staging';
import {
  CheckResult,
  failure,
  isNotDeployed,
  judgeAttach,
  judgeList,
  judgeRefusedAttach,
  judgeUpload,
  skipped,
} from './assertions';
import { cleanUp } from './cleanup';
import { assertOutsideJobWindow, assertStagingTarget, TargetFacts } from './guards';
import { Actor, buildPlan, EvidencePlan, uploadBody } from './plan';
import type { AdminPort, ClientPort } from './ports';

export interface RunDeps {
  target: TargetFacts;
  admin: AdminPort;
  client: ClientPort;
  now: () => Date;
  random: (n: number) => Buffer;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
  tombstoneWaitMs?: number;
}

export interface RunOutput {
  plan: EvidencePlan;
  results: CheckResult[];
}

type Tokens = Record<Actor, string>;

async function seed(plan: EvidencePlan, admin: AdminPort): Promise<void> {
  for (const user of plan.users) {
    await admin.createUser(user.uid, user.email);
    await admin.setClaims(user.uid, user.claims);
  }
  for (const doc of plan.docs) await admin.setDoc(doc.path, doc.data);
}

async function signInAll(plan: EvidencePlan, deps: RunDeps): Promise<Tokens> {
  const tokens = {} as Tokens;
  for (const user of plan.users) {
    const idToken = await deps.client.signInWithCustomToken(
      await deps.admin.createCustomToken(user.uid),
    );
    const audience = tokenAudience(idToken);
    if (audience !== STAGING_PROJECT_ID) {
      throw new Error(
        `${user.actor}'s ID token is for ${audience ?? '(unknown)'}, not ${STAGING_PROJECT_ID}`,
      );
    }
    tokens[user.actor] = idToken;
  }
  return tokens;
}

async function uploads(plan: EvidencePlan, tokens: Tokens, deps: RunDeps): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const c of plan.uploads) {
    const res = await deps.client.upload(tokens[c.actor], c.path, c.contentType, uploadBody(c));
    const result = judgeUpload(c, res);
    deps.log(`  ${result.outcome}  ${result.check}: ${result.actual}`);
    results.push(result);
  }
  return results;
}

const CALLABLE_CHECKS = [
  ['callable: manager attaches the lease', 'added: true'],
  ['callable: manager lists the lease as will-be-sent', 'lease: waiting'],
  ["callable: peer leader may not attach the owner's file", 'PERMISSION_DENIED'],
] as const;

/** Only after the manager's upload landed: otherwise there is nothing to attach. */
async function callables(
  plan: EvidencePlan,
  tokens: Tokens,
  deps: RunDeps,
  managerUploaded: boolean,
): Promise<CheckResult[]> {
  if (!managerUploaded) {
    return CALLABLE_CHECKS.map(([check, expected]) =>
      skipped(check, expected, "the manager's upload was refused, so there is nothing to attach"),
    );
  }
  const attach = await deps.client.callFunction(tokens.manager, 'attachPaymentDisputeEvidence', {
    disputeId: plan.disputeId,
    storagePath: plan.attachPath,
    kind: 'lease',
  });
  if (isNotDeployed(attach)) {
    return CALLABLE_CHECKS.map(([check, expected]) =>
      skipped(check, expected, 'the dispute evidence callables are not deployed'),
    );
  }
  const list = await deps.client.callFunction(tokens.manager, 'listPaymentDisputeEvidence', {
    houseId: plan.houseId,
  });
  const refused = await deps.client.callFunction(
    tokens.peerLeader,
    'attachPaymentDisputeEvidence',
    { disputeId: plan.disputeId, storagePath: plan.ownerPath, kind: 'communication' },
  );
  return [judgeAttach(attach), judgeList(list, plan.disputeId), judgeRefusedAttach(refused)];
}

/**
 * PR #366's owed check: house money staff upload dispute evidence through the
 * DEPLOYED Storage rules on regroup-e2e, where production's limit of two
 * cross-service Firestore reads per evaluation applies. Refuses before any
 * write unless every target fact names regroup-e2e, and always cleans up.
 */
export async function runDisputeEvidenceCheck(deps: RunDeps): Promise<RunOutput> {
  assertStagingTarget(deps.target);
  const now = deps.now();
  assertOutsideJobWindow(now);
  const plan = buildPlan(now, deps.random, deps.target.bucket);
  deps.log(`Target project: ${STAGING_PROJECT_ID}, bucket ${plan.bucket}. Run ${plan.runId}.`);
  deps.log(`Seeding house ${plan.houseId} and dispute ${plan.disputeId}.`);

  const results: CheckResult[] = [];
  try {
    await seed(plan, deps.admin);
    const tokens = await signInAll(plan, deps);
    results.push(...(await uploads(plan, tokens, deps)));
    const managerUploaded = results[0]?.outcome === 'PASS';
    results.push(...(await callables(plan, tokens, deps, managerUploaded)));
  } catch (err) {
    results.push(failure('run stopped early', err));
  } finally {
    deps.log('Cleaning up.');
    results.push(
      await cleanUp(plan, {
        admin: deps.admin,
        sleep: deps.sleep,
        tombstoneWaitMs: deps.tombstoneWaitMs,
      }),
    );
  }
  return { plan, results };
}
