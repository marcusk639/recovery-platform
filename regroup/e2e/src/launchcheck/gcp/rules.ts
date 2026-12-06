import { fail, pass, type Check } from '../../preflight/checks';
import { RUNBOOK, type ProjectSpec } from '../projects';
import type { Gcp } from './api';

const RULES = 'https://firebaserules.googleapis.com/v1';

type Release = { name: string; rulesetName: string; updateTime?: string };
type Ruleset = { source?: { files?: { name?: string; content?: string }[] } };

const normalize = (text: string) => text.replace(/\r\n/g, '\n').replace(/\s+$/, '');

/** Undefined when equal; otherwise where they first differ, by line. */
export function rulesDifference(committed: string, deployed: string): string | undefined {
  const a = normalize(committed).split('\n');
  const b = normalize(deployed).split('\n');
  if (a.join('\n') === b.join('\n')) return undefined;
  const line = a.findIndex((l, i) => l !== b[i]);
  const at = line === -1 ? Math.min(a.length, b.length) + 1 : line + 1;
  return `first difference at line ${at} (committed ${a.length} lines, deployed ${b.length})`;
}

async function deployedSource(gcp: Gcp, release: Release): Promise<string> {
  const ruleset = await gcp.get<Ruleset>(`${RULES}/${release.rulesetName}`);
  const files = ruleset.source?.files ?? [];
  if (files.length !== 1)
    throw new Error(`${release.rulesetName} has ${files.length} source files, expected 1`);
  return files[0].content ?? '';
}

/** Which release serves Storage rules for this project's default bucket. */
export function storageRelease(
  releases: readonly Release[],
  spec: ProjectSpec,
): Release | undefined {
  return releases.find((r) =>
    spec.storageBuckets.some((b) => r.name.endsWith(`/releases/firebase.storage/${b}`)),
  );
}

/** B1 step 2: the live Firestore and Storage rules are exactly the committed files. */
export function rulesCheck(
  gcp: Gcp,
  spec: ProjectSpec,
  readCommitted: (file: 'firestore.rules' | 'storage.rules') => string,
): Check {
  return {
    name: 'B1-2 deployed Firestore + Storage rules equal mobile/firebase/*.rules',
    async run() {
      const releases = await gcp.list<Release>(
        `${RULES}/projects/${gcp.project}/releases`,
        'releases',
      );
      const firestore = releases.find((r) => r.name.endsWith('/releases/cloud.firestore'));
      const storage = storageRelease(releases, spec);
      const problems: string[] = [];
      const ok: string[] = [];
      const compare = async (
        label: string,
        file: 'firestore.rules' | 'storage.rules',
        release?: Release,
      ) => {
        if (!release) return void problems.push(`${label}: no release found`);
        const diff = rulesDifference(readCommitted(file), await deployedSource(gcp, release));
        if (diff) problems.push(`${label} ${release.rulesetName.split('/').pop()}: ${diff}`);
        else ok.push(`${label} ${release.rulesetName.split('/').pop()}`);
      };
      await compare('Firestore', 'firestore.rules', firestore);
      await compare(`Storage (${spec.storageBuckets.join(' or ')})`, 'storage.rules', storage);
      return problems.length
        ? fail(
            `${problems.join('; ')}. Deploy the committed rules from main ` +
              `(cd regroup/mobile && npm run deploy:rules), see B1 step 2 in ${RUNBOOK}`,
          )
        : pass(`both match: ${ok.join(', ')}`);
    },
  };
}
