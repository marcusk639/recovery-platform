import type {ReactTestInstance} from 'react-test-renderer';
import {
  DEVICE,
  act,
  byTestID,
  dispatched,
  meeting,
  mockChildProps,
  mockDispatch,
  mockGetCurrentPosition,
  press,
  render,
  resetState,
  setUp,
  texts,
  visible,
} from './meetingScreenHarness';

// Characterization tests: pin the location picker and custom-location search
// before the screen is split.
setUp();

const PLACE = {
  address: '742 Evergreen Terrace, Springfield, IL',
  latitude: 39.78,
  longitude: -89.65,
  placeName: 'Home',
  city: 'Springfield',
  state: 'IL',
  zip: '62704',
  country: 'US',
};
const PLACE_LOCATION = {
  lat: 39.78,
  lng: -89.65,
  city: 'Springfield',
  state: 'IL',
  zip: '62704',
};

const chipText = (root: ReactTestInstance) =>
  texts(byTestID(root, 'meetings-location-button')[0]);

async function openPicker() {
  resetState({meetings: [meeting()], reduxLocation: DEVICE});
  const root = await render();
  mockDispatch.mockClear();
  press(root, 'meetings-location-button');
  return root;
}

function choose(place: object) {
  act(() => mockChildProps.LocationPicker.onLocationSelect(place));
}

describe('MeetingScreen — location picker', () => {
  it('opens from the location chip with an empty search', async () => {
    const root = await openPicker();
    expect(visible(root, 'meetings-location-picker-modal')).toBe(true);
    expect(mockChildProps.LocationPicker).toMatchObject({
      initialAddress: '',
      label: 'Search for meetings near...',
    });
    expect(chipText(root)).toEqual(['Near Me']);
  });

  it('Done and close both just close it', async () => {
    const root = await openPicker();
    press(root, 'location-picker-done-button');
    expect(visible(root, 'meetings-location-picker-modal')).toBe(false);
    press(root, 'meetings-location-button');
    press(root, 'location-picker-close-button');
    expect(visible(root, 'meetings-location-picker-modal')).toBe(false);
    press(root, 'meetings-location-button');
    act(() =>
      byTestID(
        root,
        'meetings-location-picker-modal',
      )[0].props.onRequestClose(),
    );
    expect(visible(root, 'meetings-location-picker-modal')).toBe(false);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('choosing a place closes the picker and fetches near it with current filters', async () => {
    const root = await openPicker();
    choose(PLACE);
    expect(visible(root, 'meetings-location-picker-modal')).toBe(false);
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: PLACE_LOCATION, filters: {day: undefined, type: undefined}},
    ]);
    expect(dispatched('meetings/setUserLocation')).toEqual([]);
  });

  it('names the place in the chip (first part, cut at 15 chars) and subtitle', async () => {
    const root = await openPicker();
    choose(PLACE);
    expect(chipText(root)).toEqual(['742 Evergreen T...']);
    expect(texts(root)).toContain('Near 742 Evergreen Terrace');
    choose({...PLACE, address: '  Elm St , Town'});
    expect(chipText(root)).toEqual(['Elm St']);
    expect(texts(root)).toContain('Near   Elm St ');
  });

  it('falls back to Custom Location when the place has no address', async () => {
    const root = await openPicker();
    choose({...PLACE, address: ''});
    expect(chipText(root)).toEqual(['Custom Location']);
    expect(texts(root)).toContain('Near your location');
  });

  it('pre-fills the picker with the chosen address next time', async () => {
    const root = await openPicker();
    choose(PLACE);
    press(root, 'meetings-location-button');
    expect(mockChildProps.LocationPicker.initialAddress).toBe(PLACE.address);
  });

  // LocationPicker holds onLocationSelect across an await (reverse geocoding
  // the "current location" button), so an older copy can fire after a newer
  // choice. Choosing only records the place; the search follows the change.
  it('a stale selection callback still searches the place it reports', async () => {
    const PLACE_B = {...PLACE, address: 'B, X', latitude: 1, longitude: 2};
    const B_LOCATION = {...PLACE_LOCATION, lat: 1, lng: 2};
    const root = await openPicker();
    choose(PLACE_B);
    press(root, 'meetings-location-button');
    const stale = mockChildProps.LocationPicker.onLocationSelect;
    press(root, 'location-picker-done-button');
    press(root, 'meetings-location-button');
    choose(PLACE);
    act(() => stale(PLACE_B));
    expect(dispatched('meetings/fetchMeetings').map(p => p.location)).toEqual([
      B_LOCATION,
      PLACE_LOCATION,
      B_LOCATION,
    ]);
    expect(chipText(root)).toEqual(['B']);
  });

  it('does not refetch when the same coordinates are chosen again', async () => {
    const root = await openPicker();
    choose(PLACE);
    press(root, 'meetings-location-button');
    choose({...PLACE, address: 'Other name, X'});
    expect(dispatched('meetings/fetchMeetings')).toHaveLength(1);
    press(root, 'meetings-location-button');
    choose({...PLACE, latitude: 1});
    expect(dispatched('meetings/fetchMeetings')).toHaveLength(2);
  });

  it('fetches near the place with the filters set at the time', async () => {
    const root = await openPicker();
    press(root, 'location-picker-done-button');
    press(root, 'meetings-filter-button');
    press(root, 'filter-day-Sunday-chip');
    press(root, 'meetings-filter-close-button');
    press(root, 'meetings-location-button');
    choose(PLACE);
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: PLACE_LOCATION, filters: {day: 'sunday', type: undefined}},
    ]);
  });

  it('then uses the place for Apply and pull-to-refresh', async () => {
    const root = await openPicker();
    choose(PLACE);
    mockDispatch.mockClear();
    press(root, 'meetings-filter-button');
    press(root, 'meetings-filter-apply-button');
    await act(async () => {
      await byTestID(
        root,
        'meetings-list',
      )[0].props.refreshControl.props.onRefresh();
    });
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: PLACE_LOCATION, filters: {day: undefined, type: undefined}},
      {location: PLACE_LOCATION, filters: {day: undefined, type: undefined}},
    ]);
  });

  it('reset drops the place and refetches near the device', async () => {
    const root = await openPicker();
    choose(PLACE);
    mockDispatch.mockClear();
    press(root, 'meetings-reset-filters-button');
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
    expect(chipText(root)).toEqual(['Near Me']);
    expect(texts(root)).toContain('Near your location');
    // Choosing the same place again searches there again.
    press(root, 'meetings-location-button');
    expect(mockChildProps.LocationPicker.initialAddress).toBe('');
    choose(PLACE);
    expect(dispatched('meetings/fetchMeetings')).toHaveLength(2);
  });

  it('shows the place while loading the first results', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    press(root, 'meetings-location-button');
    choose(PLACE);
    resetState({status: 'loading'});
    press(root, 'meetings-location-button');
    press(root, 'location-picker-done-button');
    expect(texts(byTestID(root, 'meetings-loader')[0])).toContain(
      'Searching near 742 Evergreen Terrace',
    );
  });
});
