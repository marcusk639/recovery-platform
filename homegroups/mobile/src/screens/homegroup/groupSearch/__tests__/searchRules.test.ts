import {
  DEFAULT_RADIUS,
  LOCATION_MESSAGES,
  RADIUS_OPTIONS,
  TYPE_FILTERS,
  autoSearchCenter,
  emptyMessage,
  filterGroups,
  geolocationFailure,
  headerSubtitle,
  isJoined,
  locationChipText,
  manualSearchCenter,
  pickedPlace,
  typeFilterLabel,
  typeIconName,
} from '../searchRules';
import type {HomeGroup} from '../../../../types';

const g = (fields: Partial<HomeGroup>) =>
  ({name: 'G', description: '', type: 'AA', ...fields} as HomeGroup);
const HERE = {latitude: 1, longitude: 2};
const PLACE = {latitude: 3, longitude: 4, address: 'Long Street Name, Town'};

describe('options', () => {
  it('lists the type filters and radii in display order', () => {
    expect(TYPE_FILTERS).toEqual([
      'All',
      'AA',
      'NA',
      'Celebrate Recovery',
      'Custom',
    ]);
    expect(RADIUS_OPTIONS).toEqual([5, 10, 25, 50, 100]);
    expect(DEFAULT_RADIUS).toBe(25);
  });

  it('maps each filter to its icon, and other types to none', () => {
    expect(TYPE_FILTERS.map(typeIconName)).toEqual([
      'filter-variant-remove',
      'alpha-a',
      'alpha-n',
      'party-popper',
      'cog',
    ]);
    expect(typeIconName('IOP')).toBeUndefined();
  });

  it('labels All as All Types and other filters as themselves', () => {
    expect(typeFilterLabel('All')).toBe('All Types');
    expect(typeFilterLabel('Celebrate Recovery')).toBe('Celebrate Recovery');
  });
});

describe('filterGroups', () => {
  const groups = [
    g({name: 'One', type: 'AA'}),
    g({name: 'Two', type: 'NA', description: 'Beach'}),
    g({name: 'Three', type: 'AA', city: 'Boston'}),
  ];

  it('keeps everything for All and a blank query, as a new array', () => {
    const result = filterGroups(groups, 'All', '  ');
    expect(result).toEqual(groups);
    expect(result).not.toBe(groups);
  });

  it('filters by exact type, then by the text query', () => {
    expect(filterGroups(groups, 'AA', '').map(x => x.name)).toEqual([
      'One',
      'Three',
    ]);
    expect(filterGroups(groups, 'AA', 'bos').map(x => x.name)).toEqual([
      'Three',
    ]);
    expect(filterGroups(groups, 'All', 'BEACH').map(x => x.name)).toEqual([
      'Two',
    ]);
    expect(filterGroups(groups, 'Custom', '')).toEqual([]);
  });
});

describe('pickedPlace', () => {
  it('is the custom location only while it is in use', () => {
    expect(pickedPlace(PLACE, true)).toBe(PLACE);
    expect(pickedPlace(PLACE, false)).toBeNull();
    expect(pickedPlace(null, true)).toBeNull();
  });
});

describe('autoSearchCenter', () => {
  it('prefers the device unless a picked place is in use', () => {
    expect(autoSearchCenter(HERE, PLACE, false)).toBe(HERE);
    expect(autoSearchCenter(HERE, PLACE, true)).toBe(PLACE);
    expect(autoSearchCenter(null, PLACE, true)).toBe(PLACE);
  });

  it('is null when the mode has no location', () => {
    expect(autoSearchCenter(null, null, false)).toBeNull();
    expect(autoSearchCenter(null, PLACE, false)).toBeNull();
    expect(autoSearchCenter(HERE, null, true)).toBeNull();
  });
});

describe('manualSearchCenter', () => {
  it('prefers a picked place in use, else the device', () => {
    expect(manualSearchCenter(PLACE, true, HERE)).toBe(PLACE);
    expect(manualSearchCenter(PLACE, false, HERE)).toBe(HERE);
    expect(manualSearchCenter(null, true, HERE)).toBe(HERE);
    expect(manualSearchCenter(null, false, null)).toBeNull();
  });
});

describe('headerSubtitle', () => {
  it('names the picked place, else the radius, else invites a search', () => {
    expect(headerSubtitle(PLACE, HERE, 10)).toBe(
      'Showing groups near Long Street Name',
    );
    expect(
      headerSubtitle(
        {...PLACE, address: 'A Very Long Place Name Here'},
        null,
        10,
      ),
    ).toBe('Showing groups near A Very Long Place Na...');
    expect(headerSubtitle(null, HERE, 10)).toBe(
      'Showing groups within 10 miles of your location',
    );
    expect(headerSubtitle(null, null, 10)).toBe('Search for recovery groups');
  });
});

describe('locationChipText', () => {
  it('truncates the picked place to 15 characters', () => {
    expect(locationChipText(PLACE)).toBe('Long Street Nam...');
    expect(locationChipText(null)).toBe('Search Location');
  });
});

describe('emptyMessage', () => {
  const base = {
    userLocation: HERE,
    customLocation: null,
    groupsError: null,
    nearbyCount: 0,
    searchRadius: 25,
  };

  it('asks for a location first, even over an error', () => {
    expect(emptyMessage({...base, userLocation: null, groupsError: 'x'})).toBe(
      'Search for a location to find groups',
    );
    expect(
      emptyMessage({...base, userLocation: null, customLocation: PLACE}),
    ).toBe('No groups found within 25 miles');
  });

  it('then reports an error, no groups, or over-filtering', () => {
    expect(emptyMessage({...base, groupsError: 'x'})).toBe(
      'Error loading groups. Please try again later.',
    );
    expect(emptyMessage({...base, searchRadius: 50})).toBe(
      'No groups found within 50 miles',
    );
    expect(emptyMessage({...base, nearbyCount: 3})).toBe(
      'No groups match your current filters',
    );
  });
});

describe('isJoined', () => {
  it('is false without an id', () => {
    expect(isJoined(['a'], 'a')).toBe(true);
    expect(isJoined(['a'], 'b')).toBe(false);
    expect(isJoined([''], '')).toBe(false);
    expect(isJoined(['a'], undefined)).toBe(false);
  });
});

describe('geolocationFailure', () => {
  it('treats code 1 as a denial that opens the picker', () => {
    expect(geolocationFailure(1)).toEqual({
      message: LOCATION_MESSAGES.denied,
      openPicker: true,
    });
    expect(geolocationFailure(3)).toEqual({
      message: LOCATION_MESSAGES.unavailable,
      openPicker: false,
    });
  });

  it('keeps the exact message texts', () => {
    expect(LOCATION_MESSAGES).toEqual({
      denied: 'Location access denied. Please search for a location manually.',
      blocked: 'Location access is blocked. Please enable it in Settings.',
      requestFailed: 'Error requesting location permission',
      unavailable: 'Unable to get your location. Please search manually.',
    });
  });
});
