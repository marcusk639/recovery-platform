/**
 * Read-only audit: can every group in `groups` be found through the
 * Homegroups group search? See groupSearchability.ts for exactly what is
 * checked. Writes nothing to Firestore.
 *
 * Usage (from homegroups/scripts):
 *   npx ts-node auditGroupSearchability.ts [--json report.json] [--show-names] [--max-rows N]
 *
 * Credentials: GOOGLE_APPLICATION_CREDENTIALS, else ./recovery-connect.json.
 * Only Homegroups projects are accepted (recovery-connect-cad4b, homegroups-e2e).
 * With FIRESTORE_EMULATOR_HOST set it reads the emulator instead
 * (project from GCLOUD_PROJECT, default recovery-connect-cad4b).
 *
 * Exit code: 0 all searchable, 1 some group has an error, 2 the run failed.
 */
import * as admin from 'firebase-admin';
import * as fs from 'fs';
import * as path from 'path';
import {
  checkGroup,
  GroupResult,
  GroupSearchFields,
  IssueCode,
  NameIndex,
} from './groupSearchability';

const PAGE_SIZE = 500;
/** Homegroups production and its e2e project (homegroups/.firebaserc). */
const HOMEGROUPS_PROJECTS = ['recovery-connect-cad4b', 'homegroups-e2e'];
const FIELDS = ['name', 'type', 'lat', 'lng', 'geohash', 'publicProfileEnabled', 'city', 'state'];

interface Options {
  jsonPath?: string;
  showNames: boolean;
  maxRows: number;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { showNames: false, maxRows: 200 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Error('--json needs a file path');
      opts.jsonPath = value;
    }
    else if (arg === '--show-names') opts.showNames = true;
    else if (arg === '--max-rows') opts.maxRows = Number(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: npx ts-node auditGroupSearchability.ts [--json <file>] [--show-names] [--max-rows N]',
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(opts.maxRows) || opts.maxRows < 0)
    throw new Error('--max-rows must be a whole number');
  return opts;
}

function initAdmin(): string {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    const projectId = process.env.GCLOUD_PROJECT ?? 'recovery-connect-cad4b';
    admin.initializeApp({ projectId });
    return `${projectId} (EMULATOR at ${emulator})`;
  }
  const keyPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ?? path.join(__dirname, 'recovery-connect.json');
  if (!fs.existsSync(keyPath)) {
    throw new Error(
      `No service account at ${keyPath}. Set GOOGLE_APPLICATION_CREDENTIALS or add scripts/recovery-connect.json.`,
    );
  }
  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  // Products never read each other's Firestore: refuse a non-Homegroups key.
  if (!HOMEGROUPS_PROJECTS.includes(serviceAccount.project_id)) {
    throw new Error(
      `Service account is for ${serviceAccount.project_id}, not a Homegroups project (${HOMEGROUPS_PROJECTS.join(', ')}).`,
    );
  }
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });
  return serviceAccount.project_id;
}

async function loadGroups(): Promise<GroupSearchFields[]> {
  const db = admin.firestore();
  const groups: GroupSearchFields[] = [];
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    let query = db
      .collection('groups')
      .orderBy(admin.firestore.FieldPath.documentId())
      .select(...FIELDS)
      .limit(PAGE_SIZE);
    if (last) query = query.startAfter(last);
    const page = await query.get();
    page.docs.forEach((doc) => groups.push({ id: doc.id, ...doc.data() }));
    if (page.size < PAGE_SIZE) return groups;
    last = page.docs[page.docs.length - 1];
    process.stdout.write(`  loaded ${groups.length} groups...\r`);
  }
}

function describe(group: GroupSearchFields, showNames: boolean): string {
  const place = [group.city, group.state].filter((v) => typeof v === 'string' && v).join(', ');
  const name = showNames && typeof group.name === 'string' ? ` "${group.name}"` : '';
  return `${group.id}${name}${place ? ` (${place})` : ''}`;
}

function printReport(groups: GroupSearchFields[], results: GroupResult[], opts: Options): void {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const count = (pred: (r: GroupResult) => boolean) => results.filter(pred).length;
  const issueCounts = new Map<IssueCode, { severity: string; n: number }>();
  results.forEach((r) =>
    r.issues.forEach((i) => {
      const entry = issueCounts.get(i.code) ?? { severity: i.severity, n: 0 };
      issueCounts.set(i.code, { ...entry, n: entry.n + 1 });
    }),
  );

  console.log('\n=== Group searchability ===');
  console.log(`Groups checked:                 ${results.length}`);
  console.log(`Findable by name:               ${count((r) => r.nameSearchable)}`);
  console.log(`Findable nearby (location):     ${count((r) => r.locationStatus === 'searchable')}`);
  console.log(`Opted out of nearby search:     ${count((r) => r.locationStatus === 'opted-out')}`);
  console.log(
    `Findable both ways:             ${count((r) => r.nameSearchable && r.locationStatus === 'searchable')}`,
  );
  console.log(
    `NOT findable either way:        ${count((r) => !r.nameSearchable && r.locationStatus !== 'searchable')}`,
  );

  if (issueCounts.size > 0) {
    console.log('\nIssues:');
    [...issueCounts.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .forEach(([code, { severity, n }]) =>
        console.log(`  ${severity.padEnd(7)} ${code.padEnd(24)} ${n}`),
      );
  }

  const failing = results.filter((r) => r.issues.some((i) => i.severity === 'error'));
  if (failing.length === 0) return;
  console.log(
    `\nGroups with errors (${failing.length}${failing.length > opts.maxRows ? `, first ${opts.maxRows}` : ''}):`,
  );
  failing.slice(0, opts.maxRows).forEach((r) => {
    console.log(`- ${describe(byId.get(r.id)!, opts.showNames)}`);
    r.issues.forEach((i) => console.log(`    [${i.severity}] ${i.code}: ${i.detail}`));
  });
}

async function main(): Promise<number> {
  const opts = parseArgs(process.argv.slice(2));
  const target = initAdmin();
  console.log(`Auditing group search for project ${target} (read-only)`);

  const groups = await loadGroups();
  const index = new NameIndex(groups);
  const results = groups.map((g) => checkGroup(g, index));
  const byId = new Map(groups.map((g) => [g.id, g]));
  printReport(groups, results, opts);

  if (opts.jsonPath) {
    const report = {
      project: target,
      generatedAt: new Date().toISOString(),
      results: results.map((r) => ({
        ...r,
        ...(opts.showNames ? { name: byId.get(r.id)?.name } : {}),
      })),
    };
    fs.writeFileSync(opts.jsonPath, JSON.stringify(report, null, 2));
    console.log(`\nWrote ${opts.jsonPath}`);
  }
  return results.some((r) => r.issues.some((i) => i.severity === 'error')) ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('Audit failed:', error);
    process.exit(2);
  });
