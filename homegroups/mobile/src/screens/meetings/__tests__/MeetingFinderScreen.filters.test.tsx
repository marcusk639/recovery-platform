/**
 * MeetingFinderScreen filters: the type and day chips, the favourites toggle
 * and the "Filter by name or address" box re-filter the loaded meetings
 * (filterMeetings); only a new location re-fetches, and it carries the chips
 * selected at that moment.
 */
import {
  AUSTIN,
  byTestID,
  fetches,
  filters,
  flatStyle,
  icons,
  meeting,
  mockState,
  press,
  pickPlace,
  render,
  rerender,
  setOS,
  setUp,
  texts,
  typeFilter,
} from '../../../__tests__/meetingFinderHarness';

setUp();
beforeEach(() => setOS('ios'));

const DEFAULTS = {
  searchQuery: '',
  showOnline: true,
  showInPerson: true,
  meetingType: null,
  day: null,
  showFavoritesOnly: false,
};

describe('MeetingFinderScreen filterMeetings dispatch', () => {
  it('filters with the defaults on mount once meetings have loaded', async () => {
    await render();
    expect(filters()).toEqual([DEFAULTS]);
  });

  it('does not filter while the first load is still running', async () => {
    mockState.status = 'loading';
    await render();
    expect(filters()).toEqual([]);
  });

  it('filters while loading when meetings are already listed', async () => {
    mockState.status = 'loading';
    mockState.meetings = [meeting()];
    await render();
    expect(filters()).toEqual([DEFAULTS]);
  });

  it('does not filter again when only the load status changes', async () => {
    mockState.status = 'loading';
    await render();
    rerender({status: 'succeeded'});
    expect(filters()).toEqual([]);
  });

  it('filters again when the first meetings arrive', async () => {
    mockState.status = 'loading';
    await render();
    rerender({meetings: [meeting()]});
    expect(filters()).toEqual([DEFAULTS]);
  });

  it('filters by the picked type, and by no type for All', async () => {
    const root = await render();
    await press(root, 'type-chip-NA');
    expect(filters().at(-1)).toEqual({...DEFAULTS, meetingType: 'NA'});
    await press(root, 'type-chip-All');
    expect(filters().at(-1)).toEqual(DEFAULTS);
  });

  it('filters by Celebrate Recovery and IOP', async () => {
    const root = await render();
    await press(root, 'type-chip-Celebrate Recovery');
    expect(filters().at(-1)?.meetingType).toBe('Celebrate Recovery');
    await press(root, 'type-chip-IOP');
    expect(filters().at(-1)?.meetingType).toBe('IOP');
  });

  it.each([
    ['Sun', 'sunday'],
    ['Mon', 'monday'],
    ['Tue', 'tuesday'],
    ['Wed', 'wednesday'],
    ['Thu', 'thursday'],
    ['Fri', 'friday'],
    ['Sat', 'saturday'],
  ])('filters by %s as %s', async (chip, day) => {
    const root = await render();
    await press(root, `day-chip-${chip}`);
    expect(filters().at(-1)).toEqual({...DEFAULTS, day});
  });

  it('clears the day when the active day chip is pressed again', async () => {
    const root = await render();
    await press(root, 'day-chip-Wed');
    await press(root, 'day-chip-Wed');
    expect(filters().at(-1)).toEqual(DEFAULTS);
  });

  it('switches days when another chip is pressed', async () => {
    const root = await render();
    await press(root, 'day-chip-Wed');
    await press(root, 'day-chip-Fri');
    expect(filters().at(-1)?.day).toBe('friday');
  });

  it('toggles favourites only on and off', async () => {
    const root = await render();
    await press(root, 'meeting-finder-favorites-btn');
    expect(filters().at(-1)).toEqual({...DEFAULTS, showFavoritesOnly: true});
    await press(root, 'meeting-finder-favorites-btn');
    expect(filters().at(-1)).toEqual(DEFAULTS);
  });

  it('filters by the typed text, keeping the other filters', async () => {
    const root = await render();
    await press(root, 'type-chip-AA');
    typeFilter(root, 'Main St');
    expect(filters().at(-1)).toEqual({
      ...DEFAULTS,
      meetingType: 'AA',
      searchQuery: 'Main St',
    });
    expect(byTestID(root, 'meeting-finder-search')[0].props.value).toBe(
      'Main St',
    );
  });

  it('never re-fetches for a chip, favourite or text change', async () => {
    const root = await render();
    const before = fetches().length;
    await press(root, 'type-chip-NA');
    await press(root, 'day-chip-Mon');
    await press(root, 'meeting-finder-favorites-btn');
    typeFilter(root, 'x');
    expect(fetches()).toHaveLength(before);
  });
});

describe('MeetingFinderScreen fetch filters', () => {
  it('fetches a picked place with the chips selected at that moment', async () => {
    const root = await render();
    await press(root, 'type-chip-NA');
    await press(root, 'day-chip-Tue');
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(fetches().at(-1)).toEqual({
      location: {lat: AUSTIN.latitude, lng: AUSTIN.longitude},
      filters: {day: 'tuesday', type: 'NA'},
    });
  });

  it('fetches "Use my location" with the current chips', async () => {
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    await press(root, 'type-chip-IOP');
    await press(root, 'meeting-finder-use-my-location');
    expect(fetches().at(-1)).toEqual({
      location: {lat: 40, lng: -75},
      filters: {day: undefined, type: 'IOP'},
    });
  });
});

describe('MeetingFinderScreen chip and favourites rendering', () => {
  it('lists the type chips in order and the day chips in order', async () => {
    const root = await render();
    const ids = root
      .findAll(n => typeof n.props.testID === 'string' && !!n.props.onPress)
      .map(n => n.props.testID as string);
    const unique = [...new Set(ids)];
    expect(unique.filter(id => id.startsWith('type-chip-'))).toEqual([
      'type-chip-All',
      'type-chip-AA',
      'type-chip-NA',
      'type-chip-Celebrate Recovery',
      'type-chip-IOP',
    ]);
    expect(unique.filter(id => id.startsWith('day-chip-'))).toEqual(
      ['Today', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(
        d => `day-chip-${d}`,
      ),
    );
  });

  it('marks the selected type chip active, All by default', async () => {
    const root = await render();
    expect(flatStyle(root, 'type-chip-All')).toMatchObject({
      borderColor: '#2196F3',
    });
    expect(flatStyle(root, 'type-chip-NA')).toMatchObject({
      borderColor: '#E0E0E0',
    });
    await press(root, 'type-chip-NA');
    expect(flatStyle(root, 'type-chip-NA')).toMatchObject({
      borderColor: '#2196F3',
    });
    expect(flatStyle(root, 'type-chip-All')).toMatchObject({
      borderColor: '#E0E0E0',
    });
  });

  it('marks the selected day chip active and no day chip by default', async () => {
    const root = await render();
    expect(flatStyle(root, 'day-chip-Thu')).toMatchObject({
      borderColor: '#E0E0E0',
    });
    await press(root, 'day-chip-Thu');
    expect(flatStyle(root, 'day-chip-Thu')).toMatchObject({
      borderColor: '#2196F3',
    });
  });

  it('shows an outlined grey heart until favourites only is on', async () => {
    const root = await render();
    const btn = () => byTestID(root, 'meeting-finder-favorites-btn')[0];
    expect(icons(btn())[0]).toMatchObject({
      name: 'heart-outline',
      color: '#757575',
    });
    await press(root, 'meeting-finder-favorites-btn');
    expect(icons(btn())[0]).toMatchObject({name: 'heart', color: '#E53935'});
  });

  it('shows the favourites count badge only when it is above 0', async () => {
    mockState.favoritesCount = 0;
    const root = await render();
    expect(texts(root)).not.toContain('0');
    rerender({favoritesCount: 3});
    const btn = byTestID(root, 'meeting-finder-favorites-btn')[0];
    expect(
      btn.findAll(n => n.type === 'Text').map(n => n.props.children),
    ).toEqual([3]);
  });
});
