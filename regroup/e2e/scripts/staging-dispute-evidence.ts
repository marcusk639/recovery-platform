import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exitCode, formatTable } from '../src/stagingDisputeEvidence/assertions';
import { createAdminPort, ServiceAccountKey } from '../src/stagingDisputeEvidence/adminPort';
import { createClientPort } from '../src/stagingDisputeEvidence/clientPort';
import { runDisputeEvidenceCheck } from '../src/stagingDisputeEvidence/run';
import { readStagingConfig } from '../src/stagingOperator/staging';
import { createStagingClient } from '../src/stagingOperator/stagingClient';

// Usage: GOOGLE_APPLICATION_CREDENTIALS=$HOME/.config/regroup-e2e/service-account.json \
//          npm run e2e:staging-dispute-evidence
// PR #366's owed smoke test: a house manager uploads rent dispute evidence through
// the DEPLOYED Storage rules on regroup-e2e (staging only), with refusals, the
// attach/list callables when deployed, and cleanup. Exits 1 on any FAIL.
async function main(): Promise<number> {
  const configDir = path.join(os.homedir(), '.config', 'regroup-e2e');
  const webConfigFile = path.join(configDir, 'firebase-web-config.json');
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) {
    throw new Error(
      'Set GOOGLE_APPLICATION_CREDENTIALS to the regroup-e2e service account key ($HOME/.config/regroup-e2e/service-account.json).',
    );
  }
  const key = JSON.parse(fs.readFileSync(keyFile, 'utf8')) as ServiceAccountKey;
  const webConfig = JSON.parse(fs.readFileSync(webConfigFile, 'utf8')) as {
    projectId?: string;
    storageBucket?: string;
  };
  // readStagingConfig refuses a config for any project but regroup-e2e.
  const config = readStagingConfig(webConfigFile);
  const bucket = String(webConfig.storageBucket ?? '');
  const keyProjectNumber = await createStagingClient(config, fetch).keyProject();

  // The guards in runDisputeEvidenceCheck read every fact again before any write.
  const { port: admin, projectId: adminProject } =
    key.project_id === 'regroup-e2e'
      ? createAdminPort(key, bucket)
      : { port: undefined, projectId: String(key.project_id ?? '') };
  if (!admin) {
    throw new Error(
      `The service account key is for ${adminProject || '(unknown)'}, not regroup-e2e.`,
    );
  }

  const { results } = await runDisputeEvidenceCheck({
    target: {
      serviceAccountProject: String(key.project_id ?? ''),
      adminProject,
      webConfigProject: String(webConfig.projectId ?? ''),
      keyProjectNumber,
      bucket,
      env: process.env,
    },
    admin,
    client: createClientPort(config, bucket, fetch),
    now: () => new Date(),
    random: (n) => crypto.randomBytes(n),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => console.log(line),
  });
  console.log(`\n${formatTable(results)}`);
  return exitCode(results);
}

main().then(
  (code) => process.exit(code),
  (err: Error) => {
    console.error(`staging-dispute-evidence: ${err.message}`);
    process.exit(1);
  },
);
