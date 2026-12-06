import { fail, pass, type Check } from '../../preflight/checks';
import { RUNBOOK } from '../projects';
import { FIRESTORE, type Gcp } from './api';

type IndexField = {
  fieldPath: string;
  order?: string;
  arrayConfig?: string;
  vectorConfig?: unknown;
};
export type CommittedIndexes = {
  indexes?: { collectionGroup: string; queryScope?: string; fields: IndexField[] }[];
  fieldOverrides?: {
    collectionGroup: string;
    fieldPath: string;
    indexes?: { queryScope?: string; order?: string; arrayConfig?: string }[];
  }[];
};
export type DeployedIndex = {
  name: string;
  queryScope?: string;
  fields: IndexField[];
  state?: string;
  apiScope?: string;
};
export type DeployedField = {
  name: string;
  indexConfig?: {
    usesAncestorConfig?: boolean;
    indexes?: { queryScope?: string; fields?: IndexField[]; state?: string }[];
  };
};

const fieldKey = (f: IndexField) =>
  `${f.fieldPath}:${f.order ?? (f.arrayConfig ? `array-${f.arrayConfig}` : f.vectorConfig ? 'vector' : '?')}`;

/** Firestore appends the implicit `__name__` tiebreak to every composite index it returns. */
function withoutImplicitName(fields: readonly IndexField[]): IndexField[] {
  const last = fields[fields.length - 1];
  return last?.fieldPath === '__name__' ? fields.slice(0, -1) : [...fields];
}

export const indexKey = (
  collectionGroup: string,
  queryScope: string | undefined,
  fields: readonly IndexField[],
) =>
  `${collectionGroup} [${queryScope ?? 'COLLECTION'}] (${withoutImplicitName(fields).map(fieldKey).join(', ')})`;

const groupOf = (name: string) => /\/collectionGroups\/([^/]+)\//.exec(name)?.[1] ?? '?';

export type SetDiff = { missing: string[]; extra: string[]; notReady: string[] };

export function compareIndexes(
  committed: CommittedIndexes,
  deployed: readonly DeployedIndex[],
): SetDiff {
  const want = new Set(
    (committed.indexes ?? []).map((i) => indexKey(i.collectionGroup, i.queryScope, i.fields)),
  );
  // Datastore-mode indexes are not managed by firestore.indexes.json.
  const live = deployed.filter((d) => !d.apiScope || d.apiScope === 'ANY_API');
  const have = new Map(live.map((d) => [indexKey(groupOf(d.name), d.queryScope, d.fields), d]));
  return {
    missing: [...want].filter((k) => !have.has(k)).sort(),
    extra: [...have.keys()].filter((k) => !want.has(k)).sort(),
    notReady: [...have.entries()]
      .filter(([k, d]) => want.has(k) && d.state !== 'READY')
      .map(([k, d]) => `${k} is ${d.state ?? 'in an unknown state'}`)
      .sort(),
  };
}

const overrideKey = (cg: string, field: string, scope: string | undefined, kind: string) =>
  `${cg}.${field} [${scope ?? 'COLLECTION'}] ${kind}`;

export function compareFieldOverrides(
  committed: CommittedIndexes,
  deployed: readonly DeployedField[],
): SetDiff {
  const want = new Set(
    (committed.fieldOverrides ?? []).flatMap((o) =>
      (o.indexes ?? []).map((i) =>
        overrideKey(
          o.collectionGroup,
          o.fieldPath,
          i.queryScope,
          i.order ?? `array-${i.arrayConfig}`,
        ),
      ),
    ),
  );
  const have = new Map<string, string | undefined>();
  for (const f of deployed) {
    const m = /\/collectionGroups\/([^/]+)\/fields\/([^/]+)$/.exec(f.name);
    // The API omits usesAncestorConfig when it is false (an override).
    if (!m || m[1] === '__default__' || !f.indexConfig || f.indexConfig.usesAncestorConfig)
      continue;
    for (const i of f.indexConfig.indexes ?? []) {
      const field = i.fields?.[0];
      const kind = field?.order ?? `array-${field?.arrayConfig}`;
      have.set(overrideKey(m[1], m[2], i.queryScope, kind), i.state);
    }
  }
  return {
    missing: [...want].filter((k) => !have.has(k)).sort(),
    extra: [...have.keys()].filter((k) => !want.has(k)).sort(),
    notReady: [...have.entries()]
      .filter(([k, state]) => want.has(k) && state !== 'READY')
      .map(([k, state]) => `${k} is ${state ?? 'in an unknown state'}`)
      .sort(),
  };
}

export function describeDiff(label: string, d: SetDiff): string[] {
  return [
    d.missing.length && `${label} missing: ${d.missing.join('; ')}`,
    d.extra.length && `${label} extra (live only): ${d.extra.join('; ')}`,
    d.notReady.length && `${label} not READY: ${d.notReady.join('; ')}`,
  ].filter((s): s is string => Boolean(s));
}

/** B1 step 0b: live composite indexes and field overrides are exactly the committed set, all READY. */
export function indexesCheck(gcp: Gcp, readCommitted: () => CommittedIndexes): Check {
  return {
    name: 'B1-0b Firestore indexes READY and equal firestore.indexes.json',
    async run() {
      const committed = readCommitted();
      const base = `${FIRESTORE(gcp.project)}/collectionGroups/-`;
      const indexes = await gcp.list<DeployedIndex>(`${base}/indexes`, 'indexes');
      const problems = describeDiff('index', compareIndexes(committed, indexes));
      let overrides = 0;
      if (committed.fieldOverrides?.length) {
        const filter = encodeURIComponent('indexConfig.usesAncestorConfig:false');
        const fields = await gcp.list<DeployedField>(`${base}/fields?filter=${filter}`, 'fields');
        problems.push(...describeDiff('field override', compareFieldOverrides(committed, fields)));
        overrides = committed.fieldOverrides.length;
      }
      if (problems.length) {
        return fail(
          `${problems.join(' | ')}. Deploy with cd regroup/mobile && npm run deploy:indexes; delete live-only ` +
            `indexes only after checking no query uses them (B1 step 0b, ${RUNBOOK})`,
        );
      }
      return pass(
        `${committed.indexes?.length ?? 0} composite indexes READY, ${overrides} field overrides, no extras`,
      );
    },
  };
}
