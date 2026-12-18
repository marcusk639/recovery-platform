/**
 * Pure checks that decide whether a group can be found through the
 * Homegroups group search. They mirror the two paths the app uses:
 *
 * - Name search: GroupModel.searchGroups (mobile/src/models/GroupModel.ts),
 *   a client Firestore query on `groups` ordered by `name`, run once per case
 *   variant with startAt(v).endAt(v + U+F8FF) and a shared result limit.
 * - Nearby search: the searchGroupsByLocation callable
 *   (functions/src/callable/searchGroupsByLocation.ts), a geohash range query
 *   that then reads lat/lng and skips publicProfileEnabled === false.
 *
 * If either of those files changes, update the matching simulation here.
 */
import * as geofire from 'geofire-common';

/** useGroupSearch's DEFAULT_OPTIONS.limit. */
export const SEARCH_LIMIT = 20;
/** The search hook only fires once the query has this many characters. */
export const MIN_QUERY_LENGTH = 2;
/** Values offered by GroupSearchScreen's type filter (besides "All"). */
export const FILTERABLE_TYPES = ['AA', 'NA', 'Celebrate Recovery', 'Custom'];
/** Radius for the "search from the group's own address" check. */
const SELF_SEARCH_RADIUS_M = 1000;
/** GroupModel.searchGroups appends this to each variant for endAt. */
const PREFIX_END = String.fromCharCode(0xf8ff);

export interface GroupSearchFields {
  id: string;
  name?: unknown;
  type?: unknown;
  lat?: unknown;
  lng?: unknown;
  geohash?: unknown;
  publicProfileEnabled?: unknown;
  city?: unknown;
  state?: unknown;
}

export type IssueCode =
  | 'name-missing'
  | 'name-leading-whitespace'
  | 'name-crowded-out'
  | 'name-case-sensitive'
  | 'coords-missing'
  | 'coords-invalid'
  | 'coords-break-search'
  | 'geohash-missing'
  | 'geohash-stale'
  | 'type-not-filterable';

export interface Issue {
  code: IssueCode;
  severity: 'error' | 'warning';
  detail: string;
}

export type LocationStatus = 'searchable' | 'not-searchable' | 'opted-out';

export interface GroupResult {
  id: string;
  nameSearchable: boolean;
  locationStatus: LocationStatus;
  issues: Issue[];
}

interface IndexedName {
  id: string;
  key: Buffer;
  idKey: Buffer;
}

/**
 * Every string-named group in Firestore's order for orderBy("name"):
 * UTF-8 byte order of the name, ties broken by document id.
 */
export class NameIndex {
  private readonly entries: IndexedName[];

  constructor(groups: GroupSearchFields[]) {
    this.entries = groups
      .filter((g) => typeof g.name === 'string')
      .map((g) => ({
        id: g.id,
        key: Buffer.from(g.name as string, 'utf8'),
        idKey: Buffer.from(g.id, 'utf8'),
      }))
      .sort((a, b) => Buffer.compare(a.key, b.key) || Buffer.compare(a.idKey, b.idKey));
  }

  /** Ids returned by orderBy("name").startAt(start).endAt(end).limit(limit). */
  rangeQuery(start: string, end: string, limit: number): string[] {
    const startKey = Buffer.from(start, 'utf8');
    const endKey = Buffer.from(end, 'utf8');
    const hits: string[] = [];
    for (let i = this.lowerBound(startKey); i < this.entries.length; i++) {
      if (hits.length >= limit) break;
      if (Buffer.compare(this.entries[i].key, endKey) > 0) break;
      hits.push(this.entries[i].id);
    }
    return hits;
  }

  private lowerBound(key: Buffer): number {
    let lo = 0;
    let hi = this.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (Buffer.compare(this.entries[mid].key, key) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

/** Replays GroupModel.searchGroups(query, limit) against the index. */
export function simulateNameSearch(
  index: NameIndex,
  query: string,
  limit: number = SEARCH_LIMIT,
): string[] {
  const q = query.trim();
  const variants = [
    ...new Set([q, q.toLowerCase(), q.charAt(0).toUpperCase() + q.slice(1).toLowerCase()]),
  ];
  const results = new Set<string>();
  for (const variant of variants) {
    if (results.size >= limit) break;
    const hits = index.rangeQuery(variant, variant + PREFIX_END, limit - results.size);
    hits.forEach((id) => results.add(id));
  }
  return [...results].slice(0, limit);
}

function checkName(group: GroupSearchFields, index: NameIndex): Issue[] {
  const { name } = group;
  if (typeof name !== 'string' || name.trim().length < MIN_QUERY_LENGTH) {
    return [
      {
        code: 'name-missing',
        severity: 'error',
        detail: `name must be a string with at least ${MIN_QUERY_LENGTH} non-space characters`,
      },
    ];
  }
  const typed = name.trim();
  if (!simulateNameSearch(index, typed).includes(group.id)) {
    return [
      name !== name.trimStart()
        ? {
            code: 'name-leading-whitespace',
            severity: 'error',
            detail: 'name starts with whitespace, so the trimmed search query never matches it',
          }
        : {
            code: 'name-crowded-out',
            severity: 'error',
            detail: `typing the full name returns ${SEARCH_LIMIT} other groups first`,
          },
    ];
  }
  if (!simulateNameSearch(index, typed.toLowerCase()).includes(group.id)) {
    return [
      {
        code: 'name-case-sensitive',
        severity: 'warning',
        detail: 'only found when typed with the stored capitalization',
      },
    ];
  }
  return [];
}

const isValidLat = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const isValidLng = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

function checkLocation(group: GroupSearchFields): Issue[] {
  const { lat, lng, geohash } = group;
  const hasGeohash = typeof geohash === 'string' && geohash.length > 0;
  const issues: Issue[] = [];

  if (lat === undefined || lng === undefined) {
    issues.push({ code: 'coords-missing', severity: 'error', detail: 'lat and/or lng not set' });
  } else if (!isValidLat(lat) || !isValidLng(lng)) {
    issues.push(
      hasGeohash
        ? {
            code: 'coords-break-search',
            severity: 'error',
            detail:
              'lat/lng fail geofire validation but a geohash is set: searchGroupsByLocation throws for every search whose area covers this geohash, even if the group opted out',
          }
        : {
            code: 'coords-invalid',
            severity: 'error',
            detail: 'lat/lng are not valid coordinates',
          },
    );
  }

  if (!hasGeohash) {
    issues.push({ code: 'geohash-missing', severity: 'error', detail: 'geohash not set' });
  } else if (isValidLat(lat) && isValidLng(lng)) {
    const bounds = geofire.geohashQueryBounds([lat, lng], SELF_SEARCH_RADIUS_M);
    const inBounds = bounds.some(([start, end]) => geohash >= start && geohash <= end);
    if (!inBounds) {
      issues.push({
        code: 'geohash-stale',
        severity: 'error',
        detail: `geohash does not match lat/lng (expected ${geofire.geohashForLocation([lat, lng])})`,
      });
    }
  }
  return issues;
}

function checkType(group: GroupSearchFields): Issue[] {
  if (typeof group.type === 'string' && FILTERABLE_TYPES.includes(group.type)) return [];
  return [
    {
      code: 'type-not-filterable',
      severity: 'warning',
      detail: `type ${JSON.stringify(group.type ?? null)} is not a search filter option, so the group only shows under "All"`,
    },
  ];
}

export function checkGroup(group: GroupSearchFields, index: NameIndex): GroupResult {
  const nameIssues = checkName(group, index);
  const optedOut = group.publicProfileEnabled === false;
  // The callable computes distance before it reads publicProfileEnabled, so
  // coordinates that make it throw matter even for opted-out groups.
  const locationIssues = optedOut
    ? checkLocation(group).filter((i) => i.code === 'coords-break-search')
    : checkLocation(group);
  const typeIssues = optedOut ? [] : checkType(group);
  const hasError = (issues: Issue[]) => issues.some((i) => i.severity === 'error');

  return {
    id: group.id,
    nameSearchable: !hasError(nameIssues),
    locationStatus: optedOut
      ? 'opted-out'
      : hasError(locationIssues)
        ? 'not-searchable'
        : 'searchable',
    issues: [...nameIssues, ...locationIssues, ...typeIssues],
  };
}
