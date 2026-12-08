import {
  DAY_OPTIONS,
  detailsLocationName,
  directionsUrl,
  distanceText,
  emptySubtext,
  fetchFilters,
  filterPayload,
  formatAddress,
  formatDayAndTime,
  formatMeetingTime,
  headerSubtitle,
  loadingSubtext,
  locationChipText,
  meetingCardTestID,
  meetingKey,
  optionValue,
  shouldFetchCustomLocation,
  toggledType,
} from '../meetingScreenRules';
import type {Meeting} from '../../../../types';

const m = (overrides: Partial<Meeting> = {}) =>
  ({
    id: 'm1',
    name: 'Sunrise',
    type: 'AA',
    day: 'monday',
    time: '19:00',
    ...overrides,
  } as Meeting);

describe('formatMeetingTime', () => {
  it.each([
    [undefined, 'Time TBD'],
    ['', 'Time TBD'],
    ['19:00', '7:00 PM'],
    ['19:00:00', '7:00 PM'],
    ['00:15', '12:15 AM'],
    ['7:30 PM', '7:30 AM'],
    ['nope', 'Time TBD'],
  ])('%j -> %j', (time, expected) => {
    expect(formatMeetingTime(time)).toBe(expected);
  });
});

describe('formatDayAndTime', () => {
  it('capitalizes the day and appends the time', () => {
    expect(formatDayAndTime(m({day: 'friday', time: '08:00'}))).toBe(
      'Friday at 8:00 AM',
    );
  });

  it('maps numeric days through the day options, off by one', () => {
    expect(formatDayAndTime(m({day: 1 as unknown as string}))).toBe(
      'All at 7:00 PM',
    );
    expect(formatDayAndTime(m({day: 7 as unknown as string}))).toBe(
      'Friday at 7:00 PM',
    );
  });

  it('says Schedule TBD without a day', () => {
    expect(formatDayAndTime(m({day: ''}))).toBe('Schedule TBD');
  });
});

describe('formatAddress', () => {
  it('labels online meetings', () => {
    expect(formatAddress(m({online: true, address: 'x'}))).toBe(
      'Online Meeting',
    );
  });

  it('puts the street over city, state and zip', () => {
    expect(
      formatAddress(m({street: '9 Oak', city: 'A', state: 'B', zip: 'C'})),
    ).toBe('9 Oak\nA, B, C');
    expect(formatAddress(m({address: '1 Main', street: '9 Oak'}))).toBe(
      '1 Main\n',
    );
  });

  it('says so when nothing is known', () => {
    expect(formatAddress(m())).toBe('Address not specified');
  });
});

describe('distanceText', () => {
  const from = {lat: 40, lng: -75};

  it('gives miles to one decimal', () => {
    expect(distanceText(m({lat: 40, lng: -74}), from)).toBe('52.9 mi');
  });

  it('is empty without an origin or coordinates', () => {
    expect(distanceText(m({lat: 40, lng: -74}), null)).toBe('');
    expect(distanceText(m({lat: 0, lng: -74}), from)).toBe('');
    expect(distanceText(m(), from)).toBe('');
  });
});

describe('detailsLocationName', () => {
  it('prefers online, then location, then name', () => {
    expect(detailsLocationName(m({online: true, location: 'Hall'}))).toBe(
      'Online Meeting',
    );
    expect(detailsLocationName(m({location: 'Hall'}))).toBe('Hall');
    expect(detailsLocationName(m())).toBe('Sunrise');
    expect(detailsLocationName(m({name: ''}))).toBe(
      'Location name not specified',
    );
  });
});

describe('location wording', () => {
  it('names the chip from the first address part, cut at 15', () => {
    expect(locationChipText(false, 'x')).toBe('Near Me');
    expect(locationChipText(true, null)).toBe('Custom Location');
    expect(locationChipText(true, ' Elm St , Town')).toBe('Elm St');
    expect(locationChipText(true, '742 Evergreen Terrace, X')).toBe(
      '742 Evergreen T...',
    );
  });

  it('builds the header subtitle', () => {
    expect(headerSubtitle(true, 'A, B', false)).toBe('Near A');
    expect(headerSubtitle(true, ', B', false)).toBe('Near selected location');
    expect(headerSubtitle(true, null, true)).toBe('Near your location');
    expect(headerSubtitle(false, 'A', false)).toBe(
      'Search for recovery meetings',
    );
  });

  it('builds the loading subtext', () => {
    expect(loadingSubtext(true, 'A, B')).toBe('Searching near A');
    expect(loadingSubtext(false, 'A')).toBe('Searching near your location');
  });
});

describe('emptySubtext', () => {
  it('prefers the error, then the searching state', () => {
    expect(emptySubtext('x', true)).toBe(
      'There was an error loading meetings.',
    );
    expect(emptySubtext(null, true)).toBe('Searching for meetings...');
    expect(emptySubtext(null, false)).toBe(
      'Try adjusting your search location or filters.',
    );
  });
});

describe('filter values', () => {
  it('maps chip labels to values, All to null', () => {
    expect(optionValue('All')).toBeNull();
    expect(optionValue('Monday')).toBe('monday');
    expect(DAY_OPTIONS[0]).toBe('All');
  });

  it('toggles a type chip off to All', () => {
    expect(toggledType('All', 'AA')).toBe('AA');
    expect(toggledType('AA', 'AA')).toBe('All');
    expect(toggledType('AA', 'NA')).toBe('NA');
  });

  it('builds the local filter payload', () => {
    expect(
      filterPayload({
        searchQuery: 'q',
        typeFilter: 'All',
        showOnline: false,
        showInPerson: true,
        day: 'monday',
        showFavoritesOnly: true,
      }),
    ).toEqual({
      searchQuery: 'q',
      showOnline: false,
      showInPerson: true,
      meetingType: null,
      day: 'monday',
      showFavoritesOnly: true,
    });
  });

  it('builds the fetch filters, dropping All and null', () => {
    expect(fetchFilters(null, 'All')).toEqual({
      day: undefined,
      type: undefined,
    });
    expect(fetchFilters('friday', 'NA')).toEqual({day: 'friday', type: 'NA'});
  });
});

describe('shouldFetchCustomLocation', () => {
  const here = {lat: 1, lng: 2};

  it('fetches a first or moved custom location only', () => {
    expect(shouldFetchCustomLocation(false, here, here)).toBe(true);
    expect(shouldFetchCustomLocation(true, null, here)).toBe(true);
    expect(shouldFetchCustomLocation(true, here, {lat: 1, lng: 3})).toBe(true);
    expect(shouldFetchCustomLocation(true, here, {...here, city: 'X'})).toBe(
      false,
    );
  });
});

describe('ids and links', () => {
  it('derives the card testID and list key', () => {
    expect(meetingCardTestID(m())).toBe('meeting-card-m1');
    expect(meetingCardTestID(m({id: ''}))).toBe('meeting-card-Sunrise');
    expect(meetingKey(m(), 2)).toBe('m1-2');
    expect(meetingKey(m({id: ''}), 2)).toBe('no-id-2');
  });

  it('builds a maps link per platform', () => {
    const at = m({lat: 1.5, lng: -2});
    expect(directionsUrl(at, 'ios')).toBe('maps:0,0?q=Sunrise@1.5,-2');
    expect(directionsUrl(at, 'android')).toBe('geo:0,0?q=1.5,-2(Sunrise)');
    expect(directionsUrl(at, 'web')).toBeUndefined();
  });
});
