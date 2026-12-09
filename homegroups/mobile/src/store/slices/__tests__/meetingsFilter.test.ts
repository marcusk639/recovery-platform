/**
 * Characterization tests for the meeting finder's local filtering. The
 * MeetingScreen dispatches filterMeetings on every search or filter change;
 * the matching rules themselves live in this reducer.
 */
import meetingsReducer, {
  fetchMeetings,
  filterMeetings,
  toggleFavoriteMeeting,
} from '../meetingsSlice';
import type {Meeting} from '../../../types';

const base = {
  type: 'AA',
  day: 'monday',
  time: '19:00',
} as const;
const MEETINGS = [
  {...base, id: 'a', name: 'Sunrise Serenity', city: 'Springfield'},
  {...base, id: 'b', name: 'Night Owls', location: 'Grace CHURCH'},
  {...base, id: 'c', name: 'Big Book', address: '12 Elm St', online: true},
  {...base, id: 'd', name: 'Step Study', type: 'NA', day: 'friday'},
] as Meeting[];

const DEFAULTS = {
  searchQuery: '',
  showOnline: true,
  showInPerson: true,
  meetingType: null,
  day: null,
  showFavoritesOnly: false,
};

function loaded() {
  return meetingsReducer(
    undefined,
    fetchMeetings.fulfilled({meetings: MEETINGS, groupId: undefined}, 'r', {}),
  );
}

const ids = (filters: Partial<typeof DEFAULTS>) =>
  meetingsReducer(loaded(), filterMeetings({...DEFAULTS, ...filters}))
    .filteredIds;

describe('filterMeetings — search text', () => {
  it('matches a case-insensitive substring of the name', () => {
    expect(ids({searchQuery: 'sERen'})).toEqual(['a']);
  });

  it('also matches location, address and city', () => {
    expect(ids({searchQuery: 'church'})).toEqual(['b']);
    expect(ids({searchQuery: 'elm'})).toEqual(['c']);
    expect(ids({searchQuery: 'springf'})).toEqual(['a']);
  });

  it('does not match the type or day', () => {
    expect(ids({searchQuery: 'NA'})).toEqual([]);
    expect(ids({searchQuery: 'friday'})).toEqual([]);
  });

  it('does not trim the query', () => {
    expect(ids({searchQuery: ' Owls'})).toEqual(['b']);
    expect(ids({searchQuery: 'Owls '})).toEqual([]);
  });

  it('an empty query keeps everything', () => {
    expect(ids({})).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('filterMeetings — other filters', () => {
  it('drops online or in-person meetings when that format is off', () => {
    expect(ids({showOnline: false})).toEqual(['a', 'b', 'd']);
    expect(ids({showInPerson: false})).toEqual(['c']);
    expect(ids({showOnline: false, showInPerson: false})).toEqual([]);
  });

  it('filters by exact type and by lower-cased day', () => {
    expect(ids({meetingType: 'NA'})).toEqual(['d']);
    expect(ids({day: 'Friday'})).toEqual(['d']);
  });

  it('keeps only favorites when asked', () => {
    const state = meetingsReducer(
      loaded(),
      toggleFavoriteMeeting.fulfilled(
        {meetingId: 'b', isFavorite: true} as any,
        'r',
        'b',
      ),
    );
    const next = meetingsReducer(
      state,
      filterMeetings({...DEFAULTS, showFavoritesOnly: true}),
    );
    expect(next.filteredIds).toEqual(['b']);
  });
});

describe('fetchMeetings.fulfilled', () => {
  it('replaces the filtered list with every fetched meeting, dropping local filters', () => {
    const filtered = meetingsReducer(
      loaded(),
      filterMeetings({...DEFAULTS, searchQuery: 'owls'}),
    );
    expect(filtered.filteredIds).toEqual(['b']);
    const refetched = meetingsReducer(
      filtered,
      fetchMeetings.fulfilled(
        {meetings: MEETINGS, groupId: undefined},
        'r',
        {},
      ),
    );
    expect(refetched.filteredIds).toEqual(['a', 'b', 'c', 'd']);
  });
});
