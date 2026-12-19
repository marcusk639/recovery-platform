import type {ReactTestInstance} from 'react-test-renderer';
import {ActivityIndicator} from 'react-native';
import {
  DEVICE,
  act,
  byTestID,
  dispatched,
  flush,
  has,
  meeting,
  mockDispatch,
  mockGetCurrentPosition,
  pressText,
  render,
  resetState,
  setUp,
  texts,
} from './meetingScreenHarness';
import type {Meeting} from '../types';

// Characterization tests: pin the meeting cards, loading, empty and refresh
// states of the list before the screen is split.
setUp();

async function renderCards(meetings: Partial<Meeting>[], withDevice = true) {
  resetState({meetings, reduxLocation: withDevice ? DEVICE : null});
  if (!withDevice) {
    mockGetCurrentPosition.mockImplementation(() => {});
  }
  return render();
}

const card = (root: ReactTestInstance, id: string) =>
  texts(byTestID(root, `meeting-card-${id}`)[0]);

describe('MeetingScreen — meeting cards', () => {
  it('shows day and time, distance, name, address and type', async () => {
    const root = await renderCards([meeting({lat: 40, lng: -74})]);
    expect(card(root, 'm1')).toEqual([
      'Monday at 7:00 PM',
      '52.9 mi',
      'Sunrise Group',
      '1 Main St\nSpringfield, IL, 62701',
      'AA',
    ]);
  });

  it('marks online meetings and drops the address', async () => {
    const root = await renderCards([meeting({online: true, type: 'NA'})]);
    expect(card(root, 'm1')).toEqual([
      'Monday at 7:00 PM',
      'Sunrise Group',
      'Online Meeting',
      'NA',
      'Online',
    ]);
  });

  it('formats addresses from whatever parts exist', async () => {
    const root = await renderCards([
      meeting({id: 'a', address: undefined, street: '9 Oak'}),
      meeting({id: 'b', address: undefined, city: undefined, zip: undefined}),
      meeting({
        id: 'c',
        address: undefined,
        city: undefined,
        state: undefined,
        zip: undefined,
      }),
    ]);
    expect(card(root, 'a')[2]).toBe('9 Oak\nSpringfield, IL, 62701');
    expect(card(root, 'b')[2]).toBe('\nIL');
    expect(card(root, 'c')[2]).toBe('Address not specified');
  });

  it('omits distance without a device location or meeting coordinates', async () => {
    const address = '1 Main St\nSpringfield, IL, 62701';
    const root = await renderCards([meeting({lat: 40, lng: -74})], false);
    expect(card(root, 'm1')).toEqual([
      'Monday at 7:00 PM',
      'Sunrise Group',
      address,
      'AA',
    ]);
    const noCoords = await renderCards([meeting({id: 'z', lat: 0, lng: -74})]);
    expect(card(noCoords, 'z')).toEqual([
      'Monday at 7:00 PM',
      'Sunrise Group',
      address,
      'AA',
    ]);
  });

  it.each([
    ['19:00', 'Monday at 7:00 PM'],
    ['19:00:00', 'Monday at 7:00 PM'],
    ['00:15', 'Monday at 12:15 AM'],
    ['7:30 PM', 'Monday at 7:30 AM'], // AM/PM is lost: parsed as HH:mm first
    ['garbage', 'Monday at Time TBD'],
    ['', 'Monday at Time TBD'],
  ])('formats time %j as %j', async (time, expected) => {
    const root = await renderCards([meeting({time})]);
    expect(card(root, 'm1')[0]).toBe(expected);
  });

  it.each([
    ['tuesday', 'Tuesday at 7:00 PM'],
    ['', 'Schedule TBD'],
    [1, 'All at 7:00 PM'], // numeric days are off by one: 1 is "All"
    [2, 'Sunday at 7:00 PM'],
  ])('formats day %j as %j', async (day, expected) => {
    const root = await renderCards([meeting({day: day as string})]);
    expect(card(root, 'm1')[0]).toBe(expected);
  });

  it('falls back to the name for the testID when there is no id', async () => {
    const root = await renderCards([meeting({id: '', name: 'Nameonly'})]);
    expect(has(root, 'meeting-card-Nameonly')).toBe(true);
  });

  it('keys rows by id and index', async () => {
    const root = await renderCards([meeting()]);
    const {keyExtractor} = byTestID(root, 'meetings-list')[0].props;
    expect(keyExtractor({id: 'm1'}, 0)).toBe('m1-0');
    expect(keyExtractor({id: ''}, 3)).toBe('no-id-3');
  });
});

describe('MeetingScreen — list states', () => {
  it('shows the loader instead of the list while the first search runs', async () => {
    resetState({status: 'loading'});
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    expect(has(root, 'meetings-list')).toBe(false);
    expect(texts(byTestID(root, 'meetings-loader')[0])).toEqual([
      'Finding meetings...',
      'Searching near your location',
    ]);
  });

  it('keeps the list and spins in the search box while reloading', async () => {
    resetState({status: 'loading', meetings: [meeting()]});
    const root = await render();
    expect(has(root, 'meetings-loader')).toBe(false);
    expect(has(root, 'meeting-card-m1')).toBe(true);
    expect(root.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it('shows no spinner when idle', async () => {
    const root = await renderCards([meeting()]);
    expect(root.findAllByType(ActivityIndicator)).toHaveLength(0);
  });

  it('says searching, without a reset button, when reloading an empty page', async () => {
    resetState({status: 'loading', meetings: [], filteredIds: ['gone']});
    const root = await render();
    expect(texts(root)).toContain('Searching for meetings...');
    expect(texts(root)).not.toContain('Reset Search');
  });

  it('suggests adjusting the search when nothing matches', async () => {
    const root = await renderCards([]);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'No Meetings Found',
        'Try adjusting your search location or filters.',
        'Reset Search',
      ]),
    );
  });

  it('reports a load error in the empty state', async () => {
    resetState({error: 'Failed to fetch meetings', status: 'failed'});
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    expect(texts(root)).toContain('There was an error loading meetings.');
  });

  it('Reset Search in the empty state resets and refetches near the device', async () => {
    const root = await renderCards([]);
    mockDispatch.mockClear();
    pressText(root, 'Reset Search');
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });
});

describe('MeetingScreen — refresh and paging', () => {
  it('pull-to-refresh refetches near the device and settles', async () => {
    const root = await renderCards([meeting()]);
    mockDispatch.mockClear();
    const list = () => byTestID(root, 'meetings-list')[0];
    expect(list().props.refreshControl.props.refreshing).toBe(false);
    await act(async () => {
      await list().props.refreshControl.props.onRefresh();
    });
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
    expect(list().props.refreshControl.props.refreshing).toBe(false);
  });

  it('refresh fetches nothing without a location', async () => {
    const root = await renderCards([meeting()], false);
    await act(async () => {
      await byTestID(
        root,
        'meetings-list',
      )[0].props.refreshControl.props.onRefresh();
    });
    expect(dispatched('meetings/fetchMeetings')).toEqual([]);
  });

  it('lists every meeting at once and asks for no more at the end', async () => {
    const many = Array.from({length: 30}, (_, i) =>
      meeting({id: `m${i}`, name: `Group ${i}`}),
    );
    const root = await renderCards(many);
    mockDispatch.mockClear();
    const list = byTestID(root, 'meetings-list')[0];
    expect(list.props.data).toEqual(many);
    await act(async () => {
      list.props.onEndReached?.({distanceFromEnd: 0});
      await flush();
    });
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
