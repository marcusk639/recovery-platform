import {
  DEVICE,
  byTestID,
  dispatched,
  flatStyle,
  meeting,
  mockDispatch,
  mockGetCurrentPosition,
  press,
  render,
  resetState,
  setUp,
  texts,
  visible,
  act,
} from './meetingScreenHarness';

// Characterization tests: pin search, favorites, the filter modal and reset
// before the screen is split.
setUp();

const DEFAULTS = {
  searchQuery: '',
  showOnline: true,
  showInPerson: true,
  meetingType: null,
  day: null,
  showFavoritesOnly: false,
};
const ACTIVE_CHIP = '#2196F3';

const lastFilter = () => dispatched('meetings/filterMeetings').at(-1);

/** Meetings loaded and a device fix known, as after a normal first load. */
async function renderLoaded() {
  resetState({meetings: [meeting()], reduxLocation: DEVICE});
  const root = await render();
  mockDispatch.mockClear();
  return root;
}

async function openFilters() {
  const root = await renderLoaded();
  press(root, 'meetings-filter-button');
  return root;
}

describe('MeetingScreen — search', () => {
  it('re-filters locally with the typed text, keeping the other filters', async () => {
    const root = await renderLoaded();
    act(() =>
      byTestID(root, 'meetings-search-input')[0].props.onChangeText('Sun'),
    );
    expect(dispatched('meetings/filterMeetings')).toEqual([
      {...DEFAULTS, searchQuery: 'Sun'},
    ]);
    expect(byTestID(root, 'meetings-search-input')[0].props.value).toBe('Sun');
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
  });

  it('does not filter while there are no meetings', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    act(() =>
      byTestID(root, 'meetings-search-input')[0].props.onChangeText('Sun'),
    );
    expect(dispatched('meetings/filterMeetings')).toEqual([]);
  });
});

describe('MeetingScreen — favorites', () => {
  it('labels the chip with the favorites count', async () => {
    resetState({favoritesCount: 3});
    const root = await render();
    expect(texts(root)).toContain('Favorites (3)');
    resetState({favoritesCount: 0});
    const empty = await render();
    expect(texts(byTestID(empty, 'meetings-favorites-button')[0])).toEqual([
      'Favorites',
    ]);
  });

  it('toggles the favorites-only local filter, never a favorite itself', async () => {
    const root = await renderLoaded();
    press(root, 'meetings-favorites-button');
    expect(lastFilter()).toEqual({...DEFAULTS, showFavoritesOnly: true});
    expect(flatStyle(root, 'meetings-favorites-button').backgroundColor).toBe(
      '#1976D2',
    );
    expect(root.findByProps({name: 'heart'})).toBeTruthy();
    press(root, 'meetings-favorites-button');
    expect(lastFilter()).toEqual(DEFAULTS);
    expect(root.findByProps({name: 'heart-outline'})).toBeTruthy();
    expect(dispatched('meetings/toggleFavorite')).toEqual([]);
  });
});

describe('MeetingScreen — filter modal', () => {
  it('opens from the Filters chip', async () => {
    const root = await renderLoaded();
    expect(visible(root, 'meetings-filter-modal')).toBe(false);
    press(root, 'meetings-filter-button');
    expect(visible(root, 'meetings-filter-modal')).toBe(true);
  });

  it('applies the format toggles locally as soon as they change', async () => {
    const root = await openFilters();
    press(root, 'filter-online-button');
    expect(lastFilter()).toEqual({...DEFAULTS, showOnline: false});
    press(root, 'filter-inperson-button');
    expect(lastFilter()).toEqual({
      ...DEFAULTS,
      showOnline: false,
      showInPerson: false,
    });
    // Both off: both buttons get the red warning border.
    expect(flatStyle(root, 'filter-online-button').borderColor).toBe('#E57373');
    expect(flatStyle(root, 'filter-inperson-button').borderColor).toBe(
      '#E57373',
    );
  });

  it('toggles a type chip on and back off, and names it on the Filters chip', async () => {
    const root = await openFilters();
    press(root, 'filter-type-NA-chip');
    expect(lastFilter()).toEqual({...DEFAULTS, meetingType: 'NA'});
    expect(flatStyle(root, 'filter-type-NA-chip').borderColor).toBe(
      ACTIVE_CHIP,
    );
    expect(texts(byTestID(root, 'meetings-filter-button')[0])).toEqual(['NA']);
    press(root, 'filter-type-NA-chip');
    expect(lastFilter()).toEqual(DEFAULTS);
    expect(texts(byTestID(root, 'meetings-filter-button')[0])).toEqual([
      'Filters',
    ]);
  });

  it('offers exactly these type, day and time chips', async () => {
    const root = await openFilters();
    const ids = root
      .findAll(n => typeof n.props.testID === 'string')
      .map(n => n.props.testID as string)
      .filter(id => /^filter-(type|day|time)-/.test(id));
    expect([...new Set(ids)]).toEqual([
      ...['All', 'AA', 'NA', 'Celebrate Recovery', 'Custom'].map(
        t => `filter-type-${t}-chip`,
      ),
      ...[
        'All',
        'Sunday',
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
      ].map(d => `filter-day-${d}-chip`),
      ...['All', 'Morning', 'Afternoon', 'Evening'].map(
        t => `filter-time-${t}-chip`,
      ),
    ]);
  });

  it('filters by a lower-cased day, and All clears it; a day chip never toggles off', async () => {
    const root = await openFilters();
    press(root, 'filter-day-Monday-chip');
    expect(lastFilter()).toEqual({...DEFAULTS, day: 'monday'});
    const count = dispatched('meetings/filterMeetings').length;
    press(root, 'filter-day-Monday-chip');
    expect(dispatched('meetings/filterMeetings')).toHaveLength(count);
    expect(flatStyle(root, 'filter-day-Monday-chip').borderColor).toBe(
      ACTIVE_CHIP,
    );
    press(root, 'filter-day-All-chip');
    expect(lastFilter()).toEqual(DEFAULTS);
  });

  it('highlights a time chip but neither filters nor fetches by it', async () => {
    const root = await openFilters();
    press(root, 'filter-time-Evening-chip');
    expect(flatStyle(root, 'filter-time-Evening-chip').borderColor).toBe(
      ACTIVE_CHIP,
    );
    expect(flatStyle(root, 'filter-time-All-chip').borderColor).toBe('#E0E0E0');
    press(root, 'meetings-filter-apply-button');
    expect(dispatched('meetings/filterMeetings')).toEqual([]);
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });

  it('Apply closes the modal and refetches near the device with day and type', async () => {
    const root = await openFilters();
    press(root, 'filter-day-Friday-chip');
    press(root, 'filter-type-AA-chip');
    press(root, 'meetings-filter-apply-button');
    expect(visible(root, 'meetings-filter-modal')).toBe(false);
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: 'friday', type: 'AA'}},
    ]);
  });

  it('Apply fetches nothing when no location is known', async () => {
    resetState({meetings: [meeting()]});
    const root = await render();
    press(root, 'meetings-filter-button');
    press(root, 'meetings-filter-apply-button');
    expect(visible(root, 'meetings-filter-modal')).toBe(false);
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
  });

  it('closing without applying keeps the local filters and fetches nothing', async () => {
    const root = await openFilters();
    press(root, 'filter-type-AA-chip');
    press(root, 'meetings-filter-close-button');
    expect(visible(root, 'meetings-filter-modal')).toBe(false);
    expect(lastFilter()).toEqual({...DEFAULTS, meetingType: 'AA'});
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
    press(root, 'meetings-filter-button');
    act(() =>
      byTestID(root, 'meetings-filter-modal')[0].props.onRequestClose(),
    );
    expect(visible(root, 'meetings-filter-modal')).toBe(false);
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
  });
});

describe('MeetingScreen — reset', () => {
  it('clears every filter but refetches with the day and type set before the reset', async () => {
    const root = await openFilters();
    press(root, 'filter-day-Friday-chip');
    press(root, 'filter-type-AA-chip');
    press(root, 'filter-time-Morning-chip');
    press(root, 'filter-online-button');
    press(root, 'meetings-filter-close-button');
    act(() =>
      byTestID(root, 'meetings-search-input')[0].props.onChangeText('x'),
    );
    press(root, 'meetings-favorites-button');
    mockDispatch.mockClear();

    press(root, 'meetings-reset-filters-button');
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: 'friday', type: 'AA'}},
    ]);
    expect(dispatched('meetings/filterMeetings')).toEqual([DEFAULTS]);
    expect(byTestID(root, 'meetings-search-input')[0].props.value).toBe('');
    press(root, 'meetings-filter-button');
    expect(flatStyle(root, 'filter-time-All-chip').borderColor).toBe(
      ACTIVE_CHIP,
    );
  });

  it('fetches nothing when no device location is known', async () => {
    resetState({meetings: [meeting()]});
    const root = await render();
    mockDispatch.mockClear();
    press(root, 'meetings-reset-filters-button');
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
    // Nothing changed, so nothing is re-filtered either.
    expect(dispatched('meetings/filterMeetings')).toEqual([]);
  });
});
