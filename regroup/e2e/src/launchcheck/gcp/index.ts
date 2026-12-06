import * as path from 'path';
import { functionsEnvFor } from '../../launchConfig';
import { skip, type Check, type Exec } from '../../preflight/checks';
import type { Group } from '../groups';
import { REGROUP_DIR, type ProjectSpec } from '../projects';
import { parseEnvText, TIER_PRICE_VARS } from '../tiers';
import { alertPoliciesCheck, phoneSignInCheck, storageAgentIamCheck } from './access';
import { gcloudToken, makeGcp, type FetchLike } from './api';
import { autoPayFlagsCheck, salesSwitchCheck, weeklyTransfersCheck } from './data';
import { backupsCheck, ttlCheck } from './database';
import {
  deployedFunctionsCheck,
  functionsLoader,
  parseAllFunctions,
  parseScheduledExports,
  schedulerCheck,
} from './functions';
import { indexesCheck } from './indexes';
import { rulesCheck } from './rules';
import {
  runtimeEnvCheck,
  secretVersionsCheck,
  type ExpectedEnv,
  type LaunchState,
} from './runtime';

export type RepoReader = {
  read(relToRegroup: string): string;
  list(relToRegroup: string): string[];
};

/**
 * Production deploys ship scripts/stripe-prices.env (functions env:write), so a launch-config.json
 * key is required only when that file carries it too; staging's env is hand-written, so there
 * only the prices and the flag are required.
 */
export function expectedRuntimeEnv(spec: ProjectSpec, repo: RepoReader): ExpectedEnv {
  const launch = functionsEnvFor(spec.envName);
  const source = spec.production ? parseEnvText(repo.read('scripts/stripe-prices.env')) : {};
  const required: Record<string, string | undefined> = {};
  const optional: Record<string, string> = {};
  for (const [key, value] of Object.entries(launch)) {
    if (key in source) required[key] = value;
    else optional[key] = value;
  }
  for (const name of TIER_PRICE_VARS) required[name] = source[name];
  return { required, optional };
}

export function scheduledExports(repo: RepoReader): string[] {
  const dir = 'functions/src/scheduled';
  return parseScheduledExports(
    repo
      .list(dir)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => repo.read(path.join(dir, f))),
  );
}

const productionOnly = (name: string, spec: ProjectSpec, make: () => Check): Check =>
  spec.production ? make() : { name, run: async () => skip(`production only (not ${spec.id})`) };

export type GcpDeps = {
  exec: Exec;
  fetch: FetchLike;
  spec: ProjectSpec;
  repo: RepoReader;
  state: LaunchState;
  now?: () => Date;
};

export function gcpGroup(deps: GcpDeps): Group {
  return {
    name: 'gcp',
    async prepare() {
      const auth = await gcloudToken(deps.exec);
      if ('reason' in auth) return { skip: auth.reason };
      const { spec, repo } = deps;
      const gcp = makeGcp(deps.fetch, auth.token, spec.id);
      const load = functionsLoader(gcp);
      const checks: Check[] = [
        rulesCheck(gcp, spec, (f) => repo.read(`mobile/firebase/${f}`)),
        indexesCheck(gcp, () => JSON.parse(repo.read('mobile/firebase/firestore.indexes.json'))),
        productionOnly(
          'S8 TTL policies rateLimits/connectRefreshTokens.expireAt ACTIVE',
          spec,
          () => ttlCheck(gcp),
        ),
        productionOnly('S7 delete protection + PITR + daily backup schedule', spec, () =>
          backupsCheck(gcp),
        ),
        schedulerCheck(gcp, () => scheduledExports(repo)),
        deployedFunctionsCheck(load, () =>
          parseAllFunctions(repo.read('scripts/deploy-batched.sh')),
        ),
        runtimeEnvCheck(load, () => expectedRuntimeEnv(spec, repo), deps.state),
        secretVersionsCheck(gcp, load),
        storageAgentIamCheck(gcp),
        productionOnly('M4 alert policies exist, enabled, on an enabled channel', spec, () =>
          alertPoliciesCheck(gcp),
        ),
        productionOnly('A5 phone sign-in disabled', spec, () => phoneSignInCheck(gcp)),
        autoPayFlagsCheck(gcp),
        salesSwitchCheck(gcp),
        weeklyTransfersCheck(gcp, deps.now),
      ];
      return { checks, secrets: [auth.token] };
    },
  };
}

export const repoReader = (fs: {
  readFileSync(p: string, enc: 'utf8'): string;
  readdirSync(p: string): string[];
}): RepoReader => ({
  read: (rel) => fs.readFileSync(path.join(REGROUP_DIR, rel), 'utf8'),
  list: (rel) => fs.readdirSync(path.join(REGROUP_DIR, rel)),
});
