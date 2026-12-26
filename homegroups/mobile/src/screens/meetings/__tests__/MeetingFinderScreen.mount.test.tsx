/**
 * MeetingFinderScreen on mount: the location permission, the GPS fix, the
 * first fetch, and the header line that says where the tab is searching.
 */
import {
  DEVICE,
  act,
  dispatched,
  fetches,
  flush,
  mockDispatch,
  mockGetCurrentPosition,
  mockPermissionRequest,
  mockState,
  noFix,
  press,
  pickPlace,
  render,
  setOS,
  setUp,
  texts,
} from '../../../__tests__/meetingFinderHarness';
import {PermissionsAndroid} from 'react-native';

setUp();

const DENIED = 'Location permission denied. Showing all available meetings.';
const NO_FIX = 'Unable to get your location. Showing all meetings.';

describe('MeetingFinderScreen mount: iOS', () => {
  it('asks for no Android permission and requests a fix with fixed options', async () => {
    setOS('ios');
    const request = mockPermissionRequest();
    await render();
    expect(request).not.toHaveBeenCalled();
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mockGetCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    });
  });

  it('records the fix and fetches meetings near it with no filters', async () => {
    setOS('ios');
    await render();
    expect(dispatched('meetings/setUserLocation')).toEqual([DEVICE]);
    expect(fetches()).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });

  it('records the location before it fetches', async () => {
    setOS('ios');
    await render();
    const types = mockDispatch.mock.calls.map(c => c[0].type);
    expect(types.indexOf('meetings/setUserLocation')).toBeLessThan(
      types.indexOf('meetings/fetchMeetings'),
    );
  });

  it('says "Near your location" once the fix arrives', async () => {
    setOS('ios');
    const root = await render();
    expect(texts(root)).toContain('Near your location');
    expect(texts(root)).not.toContain('Finding your location...');
  });

  it('says "Finding your location..." while the fix is pending', async () => {
    setOS('ios');
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    expect(texts(root)).toContain('Find Meetings');
    expect(texts(root)).toContain('Finding your location...');
    expect(fetches()).toEqual([]);
  });

  it('shows the no-fix message and fetches nothing when the fix fails', async () => {
    setOS('ios');
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    expect(texts(root)).toContain(NO_FIX);
    expect(texts(root)).not.toContain('Finding your location...');
    expect(fetches()).toEqual([]);
    expect(dispatched('meetings/setUserLocation')).toEqual([]);
  });
});

describe('MeetingFinderScreen mount: a stored location', () => {
  it('uses the stored location without asking for a fix or fetching', async () => {
    setOS('ios');
    mockState.reduxLocation = {lat: 1, lng: 2};
    const root = await render();
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(fetches()).toEqual([]);
    expect(texts(root)).toContain('Near your location');
  });
});

describe('MeetingFinderScreen mount: Android permission', () => {
  it('asks for fine location with the Homegroups rationale', async () => {
    setOS('android');
    const request = mockPermissionRequest().mockResolvedValue(
      PermissionsAndroid.RESULTS.GRANTED,
    );
    await render();
    expect(request).toHaveBeenCalledWith(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Location Permission',
        message: 'Homegroups needs your location to find meetings near you.',
        buttonPositive: 'OK',
      },
    );
    expect(fetches()).toEqual([
      {location: DEVICE, filters: {day: undefined, type: undefined}},
    ]);
  });

  it('shows the denied message and asks for no fix when denied', async () => {
    setOS('android');
    mockPermissionRequest().mockResolvedValue(
      PermissionsAndroid.RESULTS.DENIED,
    );
    const root = await render();
    expect(texts(root)).toContain(DENIED);
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(fetches()).toEqual([]);
  });

  it('treats "never ask again" as denied', async () => {
    setOS('android');
    mockPermissionRequest().mockResolvedValue(
      PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN,
    );
    const root = await render();
    expect(texts(root)).toContain(DENIED);
  });

  it('treats a failed permission request as denied', async () => {
    setOS('android');
    mockPermissionRequest().mockRejectedValue(new Error('no activity'));
    const root = await render();
    expect(texts(root)).toContain(DENIED);
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
  });
});

describe('MeetingFinderScreen header line priority', () => {
  it('shows the picked place over a location error', async () => {
    setOS('ios');
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(texts(root)).toContain('Near Austin, TX, USA');
    expect(texts(root)).not.toContain(NO_FIX);
  });

  it('clears the error when "Use my location" then gets a fix', async () => {
    setOS('ios');
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    mockGetCurrentPosition.mockImplementation(
      (ok: (p: object) => void) =>
        ok({coords: {latitude: DEVICE.lat, longitude: DEVICE.lng}}),
    );
    await press(root, 'meeting-finder-use-my-location');
    expect(texts(root)).toContain('Near your location');
    expect(texts(root)).not.toContain(NO_FIX);
  });

  it('keeps the pick, not the device, in the header when "Use my location" fails', async () => {
    setOS('ios');
    const root = await render();
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    mockGetCurrentPosition.mockImplementation(noFix);
    await press(root, 'meeting-finder-use-my-location');
    // The pick still wins the header line.
    expect(texts(root)).toContain('Near Austin, TX, USA');
    await act(async () => {
      await flush();
    });
    expect(texts(root)).not.toContain('Near your location');
  });
});
