import { STAGING_PROJECT_ID, STAGING_PROJECT_NUMBER } from '../stagingOperator/staging';

/**
 * Everything that says where this check would write. All of it must name
 * regroup-e2e before anything is created: production (phoenix-cleanhouse) is
 * refused by not being staging, with no way to override.
 */
export interface TargetFacts {
  /** project_id of the service-account key the Admin SDK writes with. */
  serviceAccountProject: string;
  /** projectId of the Admin app as initialized. */
  adminProject: string;
  /** projectId in the staging web config (its API key signs users in). */
  webConfigProject: string;
  /** The project number the web API key belongs to (Identity Toolkit). */
  keyProjectNumber: string;
  /** The Storage bucket the uploads go to. */
  bucket: string;
  env: Record<string, string | undefined>;
}

const EMULATOR_VARS = [
  'FIRESTORE_EMULATOR_HOST',
  'FIREBASE_AUTH_EMULATOR_HOST',
  'FIREBASE_STORAGE_EMULATOR_HOST',
  'STORAGE_EMULATOR_HOST',
];

/** Every reason the target isn't staging; empty when it is. */
export function targetProblems(f: TargetFacts): string[] {
  const problems: string[] = [];
  const expect = (what: string, actual: string, wanted: string) => {
    if (actual !== wanted) problems.push(`${what} is ${actual || '(empty)'}, not ${wanted}`);
  };
  expect('the service account project', f.serviceAccountProject, STAGING_PROJECT_ID);
  expect('the Admin SDK project', f.adminProject, STAGING_PROJECT_ID);
  expect('the web config project', f.webConfigProject, STAGING_PROJECT_ID);
  expect('the web API key project number', f.keyProjectNumber, STAGING_PROJECT_NUMBER);
  if (!f.bucket.includes(STAGING_PROJECT_ID)) {
    problems.push(`the bucket ${f.bucket || '(empty)'} is not a ${STAGING_PROJECT_ID} bucket`);
  }
  const gcloudProject = f.env.GCLOUD_PROJECT ?? f.env.GOOGLE_CLOUD_PROJECT;
  if (gcloudProject && gcloudProject !== STAGING_PROJECT_ID) {
    problems.push(`GCLOUD_PROJECT/GOOGLE_CLOUD_PROJECT is ${gcloudProject}`);
  }
  for (const name of EMULATOR_VARS) {
    if (f.env[name]) problems.push(`${name} is set (the Admin SDK would write to an emulator)`);
  }
  return problems;
}

export function assertStagingTarget(f: TargetFacts): void {
  const problems = targetProblems(f);
  if (problems.length > 0) {
    throw new Error(
      `Refusing to run: the target is not ${STAGING_PROJECT_ID}. ${problems.join('; ')}. Nothing was created.`,
    );
  }
}

/**
 * The deployed submitPaymentDisputeEvidence job runs hourly at :40 UTC and
 * claims every pending dispute. The seeded dispute lives about a minute, but
 * one claimed by the job would make it ask Stripe about a dispute id Stripe
 * never issued, so the check refuses to start near that minute.
 */
export const JOB_WINDOW_MINUTES = { from: 32, to: 50 } as const;

export function assertOutsideJobWindow(now: Date): void {
  const minute = now.getUTCMinutes();
  if (minute >= JOB_WINDOW_MINUTES.from && minute < JOB_WINDOW_MINUTES.to) {
    throw new Error(
      `Refusing to run at :${String(minute).padStart(2, '0')} UTC: the hourly dispute evidence job runs at :40. ` +
        `Run it between :${JOB_WINDOW_MINUTES.to} and :${JOB_WINDOW_MINUTES.from} past the hour. Nothing was created.`,
    );
  }
}
