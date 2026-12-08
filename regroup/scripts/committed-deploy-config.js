'use strict';
/**
 * Projects whose deploy config is committed, and the check that the deployed
 * functions/.env.<project> still matches it.
 *
 * `npm run env:write -- --project <id>` (functions/src/scripts/writeFunctionsEnv.ts)
 * writes functions/.env.<id> from the committed source, so any difference means
 * the file is stale or hand-edited. preflight-billing.js refuses the deploy
 * then, whatever the file's own TIER_BILLING_ENABLED says: a stale production
 * file without the flag would otherwise switch its own billing checks off and
 * ship with every checkout refused.
 *
 * COMMITTED_SOURCES must match CONFIG_SOURCES in writeFunctionsEnv.ts
 * (deployConfig.test.ts checks).
 */
const path = require('path');

const COMMITTED_SOURCES = {
  'phoenix-cleanhouse': 'scripts/stripe-prices.env',
};

/** Keys the committed source sets that the deployed config lacks or sets differently. */
function staleConfigKeys(deployedEnv, sourceEnv) {
  return Object.keys(sourceEnv).filter((key) => deployedEnv[key] !== sourceEnv[key]);
}

/**
 * The committed source for a project, parsed with the caller's .env parser, or
 * null when the project has none (staging keeps its values outside the repo).
 */
function readCommittedSource(projectId, regroupDir, parseEnvFile) {
  const source = projectId && COMMITTED_SOURCES[projectId];
  if (!source) return null;
  return { source, env: parseEnvFile(path.join(regroupDir, source)) };
}

/** Exits the deploy when the project has a committed source and the deployed config differs. */
function refuseStaleDeployConfig({ projectId, regroupDir, deployedEnv, parseEnvFile }) {
  const committed = readCommittedSource(projectId, regroupDir, parseEnvFile);
  if (!committed) return;
  if (!Object.keys(committed.env).length) {
    console.error(`[preflight-billing] ✗ ${committed.source} is empty or missing. Deploy blocked.`);
    process.exit(1);
  }
  const stale = staleConfigKeys(deployedEnv, committed.env);
  if (!stale.length) return;
  console.error(
    `[preflight-billing] ✗ the deployed config for ${projectId} differs from ${committed.source} ` +
      `in: ${stale.join(', ')}. Deploy blocked. Rewrite it with ` +
      `\`npm --prefix functions run env:write -- --project ${projectId}\`, or change ` +
      `${committed.source} first if the new value is intended.`,
  );
  process.exit(1);
}

module.exports = { COMMITTED_SOURCES, staleConfigKeys, refuseStaleDeployConfig };
