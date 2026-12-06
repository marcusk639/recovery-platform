import * as fs from 'fs';
import * as path from 'path';
import { repoReader, scheduledExports } from '../launchcheck/gcp/index';
import { parseAllFunctions, parseScheduledExports } from '../launchcheck/gcp/functions';
import {
  compareFieldOverrides,
  compareIndexes,
  describeDiff,
  indexKey,
} from '../launchcheck/gcp/indexes';
import { rulesDifference, storageRelease } from '../launchcheck/gcp/rules';
import { LEGACY_PRICE_IDS, PROJECTS, REGROUP_DIR } from '../launchcheck/projects';
import { parseEnvText, TIER_PRICES } from '../launchcheck/tiers';
import { PROD, STAGING } from './helpers/launchCheckFixtures';

const repo = repoReader(fs);
const read = (rel: string) => fs.readFileSync(path.join(REGROUP_DIR, rel), 'utf8');

describe('parseAllFunctions', () => {
  it('reads the list and ignores shell comments, even one holding ")"', () => {
    const script =
      'X=1\nALL_FUNCTIONS=(\n  a b # not (c)\n  # d)\n  e\n)\necho ${#ALL_FUNCTIONS[@]}';
    expect(parseAllFunctions(script)).toEqual(['a', 'b', 'e']);
  });

  it('throws when the script has no list', () => {
    expect(() => parseAllFunctions('echo hi')).toThrow(/no ALL_FUNCTIONS/);
  });

  it('reads the committed deploy-batched.sh', () => {
    const fns = parseAllFunctions(read('scripts/deploy-batched.sh'));
    expect(fns.length).toBeGreaterThan(50);
    expect(fns).toEqual(
      expect.arrayContaining(['stripeEvents', 'weeklyTransfers', 'createOperatorSubscription']),
    );
  });
});

describe('parseScheduledExports', () => {
  it('finds exported onSchedule consts, across line breaks, and nothing else', () => {
    const src = [
      "export const a = onSchedule({ schedule: '* * * * *' }, f);\nconst hidden = onSchedule(x);",
      'export const b =\n  onSchedule(\n {}, f);\n// export const c = onSchedule(x)\nexport const d = onCall(f);',
    ];
    expect(parseScheduledExports(src)).toEqual(['a', 'b']);
  });

  it('every committed scheduled export is one ALL_FUNCTIONS deploys', () => {
    const scheduled = scheduledExports(repo);
    expect(scheduled).toEqual(
      expect.arrayContaining(['weeklyTransfers', 'rentCharges', 'abandonedCheckoutSweep']),
    );
    expect(scheduled.length).toBeGreaterThanOrEqual(12);
    const all = parseAllFunctions(read('scripts/deploy-batched.sh'));
    expect(scheduled.filter((s) => !all.includes(s))).toEqual([]);
  });
});

describe('rules comparison', () => {
  it('ignores line endings and trailing whitespace', () => {
    expect(rulesDifference('a\nb\n', 'a\r\nb')).toBeUndefined();
  });

  it('names the first differing line', () => {
    expect(rulesDifference('a\nb\nc', 'a\nX\nc')).toMatch(
      /line 2 \(committed 3 lines, deployed 3\)/,
    );
    expect(rulesDifference('a\nb', 'a\nb\nc')).toMatch(/line 3/);
  });

  it("picks the release of the project's own default bucket", () => {
    const releases = [
      { name: 'projects/p/releases/cloud.firestore', rulesetName: 'r1' },
      { name: 'projects/p/releases/firebase.storage/other-bucket', rulesetName: 'r2' },
      {
        name: 'projects/p/releases/firebase.storage/regroup-e2e.firebasestorage.app',
        rulesetName: 'r3',
      },
    ];
    expect(storageRelease(releases, STAGING)?.rulesetName).toBe('r3');
    expect(storageRelease(releases, PROD)).toBeUndefined();
  });
});

describe('index set comparison', () => {
  const committed = {
    indexes: [
      {
        collectionGroup: 'chat',
        queryScope: 'COLLECTION',
        fields: [
          { fieldPath: 'a', order: 'ASCENDING' },
          { fieldPath: 'b', order: 'DESCENDING' },
        ],
      },
      {
        collectionGroup: 'tags',
        fields: [
          { fieldPath: 't', arrayConfig: 'CONTAINS' },
          { fieldPath: 'n', order: 'ASCENDING' },
        ],
      },
    ],
  };
  const live = (cg: string, fields: object[], state = 'READY', extra = {}) => ({
    name: `projects/p/databases/(default)/collectionGroups/${cg}/indexes/X`,
    queryScope: 'COLLECTION',
    fields: fields as never,
    state,
    ...extra,
  });

  it('matches when Firestore appends the implicit __name__ field', () => {
    const d = compareIndexes(committed, [
      live('chat', [
        { fieldPath: 'a', order: 'ASCENDING' },
        { fieldPath: 'b', order: 'DESCENDING' },
        { fieldPath: '__name__', order: 'DESCENDING' },
      ]),
      live('tags', [
        { fieldPath: 't', arrayConfig: 'CONTAINS' },
        { fieldPath: 'n', order: 'ASCENDING' },
      ]),
    ]);
    expect(d).toEqual({ missing: [], extra: [], notReady: [] });
  });

  it('reports missing, live-only and not-READY indexes precisely', () => {
    const d = compareIndexes(committed, [
      live(
        'chat',
        [
          { fieldPath: 'a', order: 'ASCENDING' },
          { fieldPath: 'b', order: 'DESCENDING' },
        ],
        'CREATING',
      ),
      live('na-meetings', [
        { fieldPath: 'day', order: 'ASCENDING' },
        { fieldPath: 'gehoash', order: 'ASCENDING' },
      ]),
      live('ds', [{ fieldPath: 'x', order: 'ASCENDING' }], 'READY', {
        apiScope: 'DATASTORE_MODE_API',
      }),
    ]);
    expect(d.missing).toEqual(['tags [COLLECTION] (t:array-CONTAINS, n:ASCENDING)']);
    expect(d.extra).toEqual(['na-meetings [COLLECTION] (day:ASCENDING, gehoash:ASCENDING)']);
    expect(d.notReady).toEqual(['chat [COLLECTION] (a:ASCENDING, b:DESCENDING) is CREATING']);
    expect(describeDiff('index', d)).toHaveLength(3);
  });

  it('keys an index by group, scope and ordered fields', () => {
    expect(indexKey('g', 'COLLECTION_GROUP', [{ fieldPath: 'x', order: 'ASCENDING' }])).toBe(
      'g [COLLECTION_GROUP] (x:ASCENDING)',
    );
  });

  it('compares field overrides, treating an omitted usesAncestorConfig as an override', () => {
    const overrides = {
      fieldOverrides: [
        {
          collectionGroup: 'chat',
          fieldPath: 'senderId',
          indexes: [
            { order: 'ASCENDING', queryScope: 'COLLECTION' },
            { order: 'ASCENDING', queryScope: 'COLLECTION_GROUP' },
          ],
        },
      ],
    };
    const field = (cg: string, f: string, indexes: object[], uses?: boolean) => ({
      name: `projects/p/databases/(default)/collectionGroups/${cg}/fields/${f}`,
      indexConfig: { usesAncestorConfig: uses, indexes: indexes as never },
    });
    const idx = (scope: string, state = 'READY') => ({
      queryScope: scope,
      fields: [{ fieldPath: 'senderId', order: 'ASCENDING' }],
      state,
    });
    expect(
      compareFieldOverrides(overrides, [
        field('chat', 'senderId', [idx('COLLECTION'), idx('COLLECTION_GROUP')]),
        field('__default__', '*', [idx('COLLECTION')]),
      ]),
    ).toEqual({ missing: [], extra: [], notReady: [] });
    const d = compareFieldOverrides(overrides, [
      field('chat', 'senderId', [idx('COLLECTION', 'CREATING')]),
      field('users', 'email', [idx('COLLECTION')]),
      field('x', 'y', [idx('COLLECTION')], true),
    ]);
    expect(d.missing).toEqual(['chat.senderId [COLLECTION_GROUP] ASCENDING']);
    expect(d.extra).toEqual(['users.email [COLLECTION] ASCENDING']);
    expect(d.notReady).toEqual(['chat.senderId [COLLECTION] ASCENDING is CREATING']);
  });
});

describe('copies kept equal to their sources', () => {
  it('TIER_PRICES equals SUBSCRIPTION_TIERS in functions/src/config.ts (annual = monthly x 10)', () => {
    const config = read('functions/src/config.ts');
    const tiers = [
      ...config.matchAll(
        /priceEnvVar:\s*"(\w+)",\s*annualPriceEnvVar:\s*"(\w+)",\s*amountCents:\s*(\d+)/g,
      ),
    ];
    expect(tiers).toHaveLength(6);
    const expected = Object.fromEntries(
      tiers.flatMap(([, m, a, cents]) => [
        [m, { amount: Number(cents), interval: 'month' }],
        [a, { amount: Number(cents) * 10, interval: 'year' }],
      ]),
    );
    expect(TIER_PRICES).toEqual(expected);
  });

  it('LEGACY_PRICE_IDS equals cancelLegacySubscriptions.ts', () => {
    const src = read('functions/src/scripts/cancelLegacySubscriptions.ts');
    const m = /export const LEGACY_PRICE_IDS = \[([^\]]*)\]/.exec(src);
    expect(m && [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])).toEqual(LEGACY_PRICE_IDS);
  });

  it('project domains match app-links.json and the production bucket matches environment.prod.ts', () => {
    const links = JSON.parse(read('app-links.json')).environments;
    for (const spec of Object.values(PROJECTS)) expect(links[spec.id].domain).toBe(spec.domain);
    const env = read('web/src/environments/environment.prod.ts');
    expect(PROD.storageBuckets).toContain(/storageBucket:\s*"([^"]+)"/.exec(env)![1]);
  });

  it('parseEnvText reads quotes, comments and export like the functions loader', () => {
    expect(parseEnvText('# c\nexport A="x # y"\nB=z # note\nC=\'q\'\nbad line\n')).toEqual({
      A: 'x # y',
      B: 'z',
      C: 'q',
    });
    expect(
      Object.keys(TIER_PRICES).every((k) => parseEnvText(read('scripts/stripe-prices.env'))[k]),
    ).toBe(true);
  });
});
