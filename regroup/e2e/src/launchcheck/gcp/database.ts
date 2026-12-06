import { fail, pass, type Check } from '../../preflight/checks';
import { RUNBOOK, TTL_FIELDS } from '../projects';
import { ApiError, FIRESTORE, type Gcp } from './api';

/** B1 step 7 (S8): both TTL policies ACTIVE (a CREATING policy deletes nothing yet). */
export function ttlCheck(gcp: Gcp): Check {
  return {
    name: 'S8 TTL policies rateLimits/connectRefreshTokens.expireAt ACTIVE',
    async run() {
      const states: string[] = [];
      const bad: string[] = [];
      for (const { collection, field } of TTL_FIELDS) {
        let state: string;
        try {
          const f = await gcp.get<{ ttlConfig?: { state?: string } }>(
            `${FIRESTORE(gcp.project)}/collectionGroups/${collection}/fields/${field}`,
          );
          state = f.ttlConfig?.state ?? 'no TTL policy';
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 404) throw err;
          state = 'no TTL policy';
        }
        states.push(`${collection}.${field} ${state}`);
        if (state !== 'ACTIVE') bad.push(`${collection}.${field} ${state}`);
      }
      return bad.length
        ? fail(
            `${bad.join(', ')}. Run the gcloud firestore fields ttls update commands of go-live C5b ` +
              `(B1 step 7 in ${RUNBOOK}); a new policy takes a while to reach ACTIVE`,
          )
        : pass(states.join(', '));
    },
  };
}

type Database = { deleteProtectionState?: string; pointInTimeRecoveryEnablement?: string };
type BackupSchedule = {
  name: string;
  retention?: string;
  dailyRecurrence?: object;
  weeklyRecurrence?: object;
};

/** B1 step -1 (S7): delete protection, PITR and a daily backup schedule. */
export function backupsCheck(gcp: Gcp): Check {
  return {
    name: 'S7 delete protection + PITR + daily backup schedule',
    async run() {
      const db = await gcp.get<Database>(FIRESTORE(gcp.project));
      const { backupSchedules = [] } = await gcp.get<{ backupSchedules?: BackupSchedule[] }>(
        `${FIRESTORE(gcp.project)}/backupSchedules`,
      );
      const daily = backupSchedules.filter((s) => s.dailyRecurrence);
      const problems = [
        db.deleteProtectionState !== 'DELETE_PROTECTION_ENABLED' &&
          `delete protection is ${db.deleteProtectionState ?? 'unset'}`,
        db.pointInTimeRecoveryEnablement !== 'POINT_IN_TIME_RECOVERY_ENABLED' &&
          `PITR is ${db.pointInTimeRecoveryEnablement ?? 'unset'}`,
        daily.length === 0 &&
          `no daily backup schedule (${backupSchedules.length} schedules in all)`,
      ].filter((p): p is string => Boolean(p));
      if (problems.length) {
        return fail(
          `${problems.join('; ')}. See go-live A6 (B1 step -1 in ${RUNBOOK}) and data-recovery.md`,
        );
      }
      const retention = daily.map((s) => s.retention ?? '?').join(', ');
      return pass(`delete protection on, PITR on, daily backup schedule (retention ${retention})`);
    },
  };
}
