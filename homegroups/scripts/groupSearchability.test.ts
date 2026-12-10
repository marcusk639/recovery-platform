import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as geofire from 'geofire-common';
import { NameIndex, simulateNameSearch, checkGroup, GroupSearchFields } from './groupSearchability';

const DENVER: [number, number] = [39.7392, -104.9903];
const BOULDER: [number, number] = [40.015, -105.2705];

function group(id: string, overrides: Partial<GroupSearchFields> = {}): GroupSearchFields {
  return {
    id,
    name: `Group ${id}`,
    type: 'AA',
    lat: DENVER[0],
    lng: DENVER[1],
    geohash: geofire.geohashForLocation(DENVER),
    ...overrides,
  };
}

function codes(g: GroupSearchFields, all: GroupSearchFields[] = [g]) {
  return checkGroup(g, new NameIndex(all)).issues.map((i) => i.code);
}

test("simulateNameSearch matches the app's case variants and prefix range", () => {
  const index = new NameIndex([
    group('a', { name: 'Sunrise Group' }),
    group('b', { name: 'sunset crew' }),
    group('c', { name: 'Big Book' }),
  ]);
  // Variants run in order: as typed, lowercase, Title-case.
  assert.deepEqual(simulateNameSearch(index, 'Sun', 20), ['a', 'b']);
  assert.deepEqual(simulateNameSearch(index, 'SUN', 20), ['b', 'a']);
  assert.deepEqual(simulateNameSearch(index, 'Big Bo', 20), ['c']);
  assert.deepEqual(simulateNameSearch(index, 'big book', 20), []);
});

test('simulateNameSearch keeps the first `limit` hits in name then id order', () => {
  const groups = Array.from({ length: 25 }, (_, i) =>
    group(`g${String(i).padStart(2, '0')}`, { name: 'Serenity' }),
  );
  const hits = simulateNameSearch(new NameIndex(groups), 'Serenity', 20);
  assert.equal(hits.length, 20);
  assert.equal(hits[0], 'g00');
  assert.ok(!hits.includes('g24'));
});

test('a well-formed group has no issues', () => {
  assert.deepEqual(codes(group('ok')), []);
});

test('a group with no usable name is not searchable by name', () => {
  assert.deepEqual(codes(group('x', { name: undefined })), ['name-missing']);
  assert.deepEqual(codes(group('x', { name: ' A ' })), ['name-missing']);
});

test('a name with leading whitespace never matches the trimmed query', () => {
  assert.ok(codes(group('x', { name: '  Serenity' })).includes('name-leading-whitespace'));
});

test('a group pushed past the 20-result limit by same-name groups is crowded out', () => {
  const groups = Array.from({ length: 21 }, (_, i) =>
    group(`g${String(i).padStart(2, '0')}`, { name: 'Serenity' }),
  );
  const index = new NameIndex(groups);
  assert.ok(!checkGroup(groups[0], index).issues.some((i) => i.code === 'name-crowded-out'));
  assert.ok(checkGroup(groups[20], index).issues.some((i) => i.code === 'name-crowded-out'));
});

test('a mixed-case name typed in lowercase is a warning, not an error', () => {
  const result = checkGroup(
    group('x', { name: 'AA Big Book' }),
    new NameIndex([group('x', { name: 'AA Big Book' })]),
  );
  assert.deepEqual(
    result.issues.map((i) => [i.code, i.severity]),
    [['name-case-sensitive', 'warning']],
  );
  assert.equal(result.nameSearchable, true);
});

test('publicProfileEnabled false is an opt-out, not an error', () => {
  const optedOut = group('x', { publicProfileEnabled: false, lat: undefined });
  const result = checkGroup(optedOut, new NameIndex([optedOut]));
  assert.equal(result.locationStatus, 'opted-out');
  assert.ok(!result.issues.some((i) => i.severity === 'error'));
});

test('missing coordinates or geohash hide a group from nearby search', () => {
  assert.ok(codes(group('x', { lat: undefined })).includes('coords-missing'));
  assert.ok(codes(group('x', { geohash: undefined })).includes('geohash-missing'));
});

test('a geohash that no longer matches lat/lng is stale', () => {
  const stale = group('x', { geohash: geofire.geohashForLocation(BOULDER) });
  assert.deepEqual(codes(stale), ['geohash-stale']);
});

test('non-numeric coordinates beside a geohash break nearby search for everyone', () => {
  const bad = group('x', { lat: '39.7392' as unknown as number });
  assert.ok(codes(bad).includes('coords-break-search'));
  const nulled = group('x', { lng: null as unknown as number });
  assert.ok(codes(nulled).includes('coords-break-search'));
});

test('out-of-range or NaN coordinates beside a geohash also break nearby search', () => {
  // geofire's validateLocation throws for NaN and out-of-range numbers too.
  assert.ok(codes(group('x', { lat: 120 })).includes('coords-break-search'));
  assert.ok(codes(group('x', { lng: NaN })).includes('coords-break-search'));
});

test('invalid coordinates without a geohash only hide the group itself', () => {
  const issues = codes(group('x', { lat: 120, geohash: undefined }));
  assert.ok(issues.includes('coords-invalid'));
  assert.ok(!issues.includes('coords-break-search'));
});

test('one missing coordinate makes the callable skip the group, not throw', () => {
  const issues = codes(group('x', { lng: undefined }));
  assert.ok(issues.includes('coords-missing'));
  assert.ok(!issues.includes('coords-break-search'));
});

test('an opted-out group with bad coordinates still breaks nearby search', () => {
  // The callable computes distance before it reads publicProfileEnabled.
  const g = group('x', { publicProfileEnabled: false, lat: '39.7' as unknown as number });
  const result = checkGroup(g, new NameIndex([g]));
  assert.equal(result.locationStatus, 'opted-out');
  assert.ok(result.issues.some((i) => i.code === 'coords-break-search'));
});

test('name order follows UTF-8 bytes, as Firestore does, not UTF-16 units', () => {
  // U+FF5E sorts after U+1F600 in UTF-16 (surrogate 0xD83D) but before it in UTF-8.
  const index = new NameIndex([
    group('emoji', { name: 'Ab\u{1F600}' }),
    group('fullwidth', { name: 'Ab～' }),
  ]);
  assert.deepEqual(index.rangeQuery('Ab', 'Ac', 20), ['fullwidth', 'emoji']);
  // Both sort above the app's "Ab" + U+F8FF end bound, so a prefix search misses them.
  assert.deepEqual(simulateNameSearch(index, 'Ab', 20), []);
});

test('a type outside the search filter list is a warning', () => {
  const result = checkGroup(group('x', { type: 'IOP' }), new NameIndex([]));
  assert.ok(
    result.issues.some((i) => i.code === 'type-not-filterable' && i.severity === 'warning'),
  );
});
