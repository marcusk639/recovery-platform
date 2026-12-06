import { fail, pass, type Check } from '../../preflight/checks';
import { REGION, RUNBOOK } from '../projects';
import type { Gcp } from './api';

/**
 * ALL_FUNCTIONS of regroup/scripts/deploy-batched.sh, read as
 * functions/src/__tests__/deployList.test.ts reads it (which keeps it equal to the exports):
 * shell comments dropped first, "#" only at line start or after whitespace.
 */
export function parseAllFunctions(script: string): string[] {
  const uncommented = script.replace(/(^|\s)#.*$/gm, '$1');
  const m = uncommented.match(/ALL_FUNCTIONS=\(([^)]*)\)/);
  if (!m) throw new Error('deploy-batched.sh has no ALL_FUNCTIONS=( ... )');
  return m[1].split(/\s+/).filter(Boolean);
}

/** Names of `export const X = onSchedule(` across the given sources, sorted. */
export function parseScheduledExports(sources: readonly string[]): string[] {
  const names = new Set<string>();
  for (const text of sources) {
    for (const m of text.matchAll(/^export\s+const\s+(\w+)\s*=\s*onSchedule\s*\(/gm))
      names.add(m[1]);
  }
  return [...names].sort();
}

export type DeployedFunction = {
  name: string;
  state?: string;
  environment?: string;
  serviceConfig?: {
    environmentVariables?: Record<string, string>;
    secretEnvironmentVariables?: {
      key: string;
      secret: string;
      version?: string;
      projectId?: string;
    }[];
  };
};

export const shortName = (fullName: string) => fullName.split('/').pop() ?? fullName;

/** The web codebase's SSR function deploys with the website, not with ALL_FUNCTIONS. */
const OTHER_CODEBASES = new Set(['ssr']);

/** One read of the region's functions, shared by checks 6 to 8. */
export function functionsLoader(gcp: Gcp): () => Promise<DeployedFunction[]> {
  let cached: Promise<DeployedFunction[]> | undefined;
  return () =>
    (cached ??= gcp.list<DeployedFunction>(
      `https://cloudfunctions.googleapis.com/v2/projects/${gcp.project}/locations/${REGION}/functions?pageSize=500`,
      'functions',
    ));
}

/** B1 step 1: every function in ALL_FUNCTIONS deployed and ACTIVE, and nothing else. */
export function deployedFunctionsCheck(
  load: () => Promise<DeployedFunction[]>,
  allFunctions: () => string[],
): Check {
  return {
    name: 'B1-1 deployed functions equal ALL_FUNCTIONS, all ACTIVE',
    async run() {
      const want = new Set(allFunctions());
      const deployed = (await load()).filter((f) => !OTHER_CODEBASES.has(shortName(f.name)));
      const have = new Map(deployed.map((f) => [shortName(f.name), f]));
      const missing = [...want].filter((n) => !have.has(n)).sort();
      const extra = [...have.keys()].filter((n) => !want.has(n)).sort();
      const notActive = [...have.values()]
        .filter((f) => want.has(shortName(f.name)) && f.state !== 'ACTIVE')
        .map((f) => `${shortName(f.name)} ${f.state ?? '?'}`);
      const gen1 = [...have.values()]
        .filter((f) => f.environment === 'GEN_1')
        .map((f) => shortName(f.name));
      const problems = [
        missing.length && `not deployed: ${missing.join(', ')}`,
        extra.length && `deployed but not in ALL_FUNCTIONS: ${extra.join(', ')}`,
        notActive.length && `not ACTIVE: ${notActive.join(', ')}`,
      ].filter(Boolean);
      if (problems.length) {
        return fail(
          `${problems.join('; ')}. Redeploy (B1 step 1 in ${RUNBOOK}); after 429 retries check each function's state`,
        );
      }
      const note = gen1.length ? ` (gen1: ${gen1.join(', ')})` : '';
      return pass(`${want.size} functions deployed and ACTIVE in ${REGION}${note}`);
    },
  };
}

type SchedulerJob = { name: string; state?: string; schedule?: string };

export const schedulerJobId = (fn: string) => `firebase-schedule-${fn}-${REGION}`;

/** Runbook 6b: each onSchedule export has its Cloud Scheduler job, ENABLED. */
export function schedulerCheck(gcp: Gcp, scheduled: () => string[]): Check {
  return {
    name: '6b every onSchedule export has an ENABLED scheduler job',
    async run() {
      const fns = scheduled();
      if (fns.length === 0)
        return fail('found no onSchedule exports in regroup/functions/src/scheduled');
      const jobs = await gcp.list<SchedulerJob>(
        `https://cloudscheduler.googleapis.com/v1/projects/${gcp.project}/locations/${REGION}/jobs`,
        'jobs',
      );
      const byId = new Map(jobs.map((j) => [shortName(j.name), j]));
      const problems = fns
        .map((fn) => {
          const job = byId.get(schedulerJobId(fn));
          if (!job) return `${fn}: no job ${schedulerJobId(fn)}`;
          return job.state === 'ENABLED' ? undefined : `${fn}: job ${job.state ?? '?'}`;
        })
        .filter((p): p is string => Boolean(p));
      return problems.length
        ? fail(
            `${problems.join('; ')}. Deploying the function creates its job; resume a PAUSED one with ` +
              `gcloud scheduler jobs resume (runbook 6b, Phase 3 in ${RUNBOOK})`,
          )
        : pass(`${fns.length} jobs ENABLED: ${fns.join(', ')}`);
    },
  };
}
