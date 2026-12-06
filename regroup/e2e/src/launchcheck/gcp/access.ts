import { fail, pass, type Check } from '../../preflight/checks';
import { ALERT_POLICIES, RUNBOOK } from '../projects';
import { ApiError, type Gcp } from './api';

const CRM = 'https://cloudresourcemanager.googleapis.com/v1/projects';
const MONITORING = 'https://monitoring.googleapis.com/v3';
export const STORAGE_RULES_ROLE = 'roles/firebaserules.firestoreServiceAgent';

/** Runbook 5d: the Storage service agent may read Firestore from Storage rules. */
export function storageAgentIamCheck(gcp: Gcp): Check {
  return {
    name: '5d Storage service agent has firebaserules.firestoreServiceAgent',
    async run() {
      const { projectNumber } = await gcp.get<{ projectNumber?: string }>(`${CRM}/${gcp.project}`);
      if (!projectNumber) return fail('could not read the project number');
      const member = `serviceAccount:service-${projectNumber}@gcp-sa-firebasestorage.iam.gserviceaccount.com`;
      const policy = await gcp.post<{ bindings?: { role: string; members?: string[] }[] }>(
        `${CRM}/${gcp.project}:getIamPolicy`,
        {},
      );
      const granted = (policy.bindings ?? []).some(
        (b) => b.role === STORAGE_RULES_ROLE && (b.members ?? []).includes(member),
      );
      return granted
        ? pass(`${STORAGE_RULES_ROLE} on ${member.split(':')[1]}`)
        : fail(
            `${member.split(':')[1]} lacks ${STORAGE_RULES_ROLE}: every dispute-evidence upload is refused. ` +
              `Grant it with gcloud projects add-iam-policy-binding (B1 step 2 in ${RUNBOOK})`,
          );
    },
  };
}

type Policy = { displayName?: string; enabled?: boolean; notificationChannels?: string[] };

async function getOrUndefined<T>(gcp: Gcp, url: string): Promise<T | undefined> {
  try {
    return await gcp.get<T>(url);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return undefined;
    throw err;
  }
}

/** M4: each Phase 4 alert policy exists, is enabled and notifies an enabled channel. */
export function alertPoliciesCheck(gcp: Gcp): Check {
  return {
    name: 'M4 alert policies exist, enabled, on an enabled channel',
    async run() {
      const channelEnabled = new Map<string, boolean>();
      const problems: string[] = [];
      for (const { id, what } of ALERT_POLICIES) {
        const policy = await getOrUndefined<Policy>(
          gcp,
          `${MONITORING}/projects/${gcp.project}/alertPolicies/${id}`,
        );
        if (!policy) {
          problems.push(`${what} (${id}) not found`);
          continue;
        }
        if (policy.enabled !== true) problems.push(`${what} (${id}) disabled`);
        let live = 0;
        for (const ch of policy.notificationChannels ?? []) {
          if (!channelEnabled.has(ch)) {
            const c = await getOrUndefined<{ enabled?: boolean }>(gcp, `${MONITORING}/${ch}`);
            channelEnabled.set(ch, c?.enabled === true);
          }
          if (channelEnabled.get(ch)) live++;
        }
        if (live === 0) problems.push(`${what} (${id}) notifies no enabled channel`);
      }
      return problems.length
        ? fail(`${problems.join('; ')}. See M4, Phase 4 in ${RUNBOOK} (go-live C9)`)
        : pass(
            `${ALERT_POLICIES.length} policies enabled on ${[...channelEnabled.values()].filter(Boolean).length} ` +
              'enabled channel(s); the account-deletion policy has no id in the runbook and is not checked',
          );
    },
  };
}

/** Go-live A5 (old M11, #288): the Phone provider is disabled. */
export function phoneSignInCheck(gcp: Gcp): Check {
  return {
    name: 'A5 phone sign-in disabled',
    async run() {
      const config = await gcp.get<{ signIn?: { phoneNumber?: { enabled?: boolean } } }>(
        `https://identitytoolkit.googleapis.com/admin/v2/projects/${gcp.project}/config`,
      );
      return config.signIn?.phoneNumber?.enabled === true
        ? fail(
            `the Phone provider is enabled. Firebase console -> Authentication -> Sign-in method -> Phone -> ` +
              `disable (go-live A5, Phase 1 in ${RUNBOOK})`,
          )
        : pass('the Phone provider is disabled');
    },
  };
}
