import {PermissionsAndroid} from 'react-native';
import {
  DEVICE,
  dispatched,
  dispatchedTypes,
  has,
  meeting,
  mockChildProps,
  mockGetCurrentPosition,
  pressText,
  render,
  resetState,
  setOS,
  setUp,
  texts,
  visible,
  act,
  byTestID,
  captureLogs,
  rerender,
} from './meetingScreenHarness';

// Characterization tests: pin the first load (device location, permission,
// initial dispatches) before the screen is split.
setUp();

const DENIED = 'Location permission denied. Search for a location manually.';
const NO_FIX =
  'Unable to get your location. Check permissions or search manually.';

describe('MeetingScreen — first load with no meetings yet', () => {
  it('asks for one high-accuracy fix, then stores it and fetches near it', async () => {
    await render();
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mockGetCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    });
    expect(dispatchedTypes()).toEqual([
      'meetings/setUserLocation',
      'meetings/fetchMeetings',
    ]);
    expect(dispatched('meetings/setUserLocation')).toEqual([DEVICE]);
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });

  it('says it is near the device once the fix arrives', async () => {
    const root = await render();
    expect(texts(root)).toContain('Near your location');
  });

  it('shows the generic subtitle while no location is known', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    expect(texts(root)).toContain('Search for recovery meetings');
    expect(dispatchedTypes()).toEqual([]);
  });

  it('does not prompt for permission on iOS', async () => {
    const request = jest.spyOn(PermissionsAndroid, 'request');
    await render();
    expect(request).not.toHaveBeenCalled();
  });

  it('starts from the location already in the store but still asks for a fix', async () => {
    resetState({reduxLocation: {lat: 1, lng: 2}});
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    expect(texts(root)).toContain('Near your location');
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('fetches with the mount-time filters even when the fix lands after a filter change', async () => {
    let success!: (p: object) => void;
    mockGetCurrentPosition.mockImplementation(s => (success = s));
    const root = await render();
    act(() => byTestID(root, 'meetings-filter-button')[0].props.onPress());
    act(() => byTestID(root, 'filter-day-Monday-chip')[0].props.onPress());
    act(() => byTestID(root, 'filter-type-AA-chip')[0].props.onPress());
    act(() => success({coords: {latitude: DEVICE.lat, longitude: DEVICE.lng}}));
    expect(dispatched('meetings/fetchMeetings')).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });
});

describe('MeetingScreen — first load with meetings already in the store', () => {
  it('skips the location fix and re-applies the default local filters', async () => {
    resetState({meetings: [meeting()]});
    await render();
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(dispatchedTypes()).toEqual(['meetings/filterMeetings']);
    expect(dispatched('meetings/filterMeetings')).toEqual([
      {
        searchQuery: '',
        showOnline: true,
        showInPerson: true,
        meetingType: null,
        day: null,
        showFavoritesOnly: false,
      },
    ]);
  });
});

describe('MeetingScreen — meetings arriving after mount', () => {
  it('does not ask for the location again or re-filter when they land', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    rerender({meetings: [meeting()], status: 'succeeded'});
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(dispatchedTypes()).toEqual([]);
    expect(has(root, 'meeting-card-m1')).toBe(true);
  });

  it('does not apply a search typed before they landed until it changes', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    const search = () => byTestID(root, 'meetings-search-input')[0];
    act(() => search().props.onChangeText('Sun'));
    rerender({meetings: [meeting()]});
    expect(dispatched('meetings/filterMeetings')).toEqual([]);
    expect(search().props.value).toBe('Sun');
    act(() => search().props.onChangeText('Sunr'));
    expect(dispatched('meetings/filterMeetings')).toEqual([
      expect.objectContaining({searchQuery: 'Sunr'}),
    ]);
  });
});

describe('MeetingScreen — Android permission', () => {
  beforeEach(() => setOS('android'));

  it('asks for fine location with the app rationale, then fetches when granted', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    await render();
    expect(request).toHaveBeenCalledWith(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Location Permission',
        message:
          'Homegroups needs access to your location to find meetings near you.',
        buttonPositive: 'OK',
      },
    );
    expect(dispatched('meetings/fetchMeetings')).toHaveLength(1);
  });

  it('shows the denial message and fetches nothing when denied', async () => {
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const root = await render();
    expect(texts(root)).toContain(DENIED);
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(dispatchedTypes()).toEqual([]);
  });

  it('treats a failed permission request as a denial and logs it', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('boom');
    jest.spyOn(PermissionsAndroid, 'request').mockRejectedValue(failure);
    const root = await render();
    expect(texts(root)).toContain(DENIED);
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('hides the denial message when the store already has a location', async () => {
    resetState({reduxLocation: {lat: 1, lng: 2}});
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const root = await render();
    expect(texts(root)).not.toContain(DENIED);
  });

  it('opens the location picker from the error banner', async () => {
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const root = await render();
    expect(visible(root, 'meetings-location-picker-modal')).toBe(false);
    pressText(root, 'Search Location');
    expect(visible(root, 'meetings-location-picker-modal')).toBe(true);
    expect(mockChildProps.LocationPicker).toBeDefined();
  });
});

describe('MeetingScreen — location failures', () => {
  it('shows the no-fix message and logs the failure when the fix fails', async () => {
    const {logged} = captureLogs();
    const failure = {code: 3, message: 'timeout'};
    mockGetCurrentPosition.mockImplementation((_s, fail) => fail(failure));
    const root = await render();
    expect(texts(root)).toContain(NO_FIX);
    expect(logged(failure)).toBe(true);
    expect(dispatchedTypes()).toEqual([]);
  });

  it('shows a services message when asking for a fix throws', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('no module');
    mockGetCurrentPosition.mockImplementation(() => {
      throw failure;
    });
    const root = await render();
    expect(texts(root)).toContain('Error accessing location services');
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('keeps the list (not the loader) under the error banner', async () => {
    mockGetCurrentPosition.mockImplementation((_s, fail) => fail({code: 1}));
    captureLogs();
    const root = await render();
    expect(has(root, 'meetings-list')).toBe(true);
    expect(has(root, 'meetings-loader')).toBe(false);
  });
});
