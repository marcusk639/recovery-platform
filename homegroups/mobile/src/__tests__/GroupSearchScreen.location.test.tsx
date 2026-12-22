import {PermissionsAndroid} from 'react-native';
import {
  HERE,
  PICKED,
  alertSpy,
  alertTitles,
  callChild,
  locationSearches,
  mockChildProps,
  mockGetCurrentPosition,
  mockOpenSettings,
  mockRequestPermission,
  mockState,
  onPlatform,
  press,
  pressableOf,
  pressAlertButton,
  render,
  setUp,
  texts,
} from './groupSearchHarness';

// Characterization tests: pin the permission and geolocation paths, the
// header subtitle and the location error banner.
setUp();

const DENIED = 'Location access denied. Please search for a location manually.';
const BLOCKED = 'Location access is blocked. Please enable it in Settings.';
const REQUEST_FAILED = 'Error requesting location permission';
const UNAVAILABLE = 'Unable to get your location. Please search manually.';
const LOCATION_ERROR_ALERT = [
  'Location Error',
  'Could not get your location. Please use the location search to find groups.',
];

/** Every argument any console method received, stringified. */
const consoleOutput = () =>
  [console.log, console.warn, console.error]
    .flatMap(fn => (fn as jest.Mock).mock.calls)
    .map(args => args.map(a => JSON.stringify(a) ?? String(a)).join(' '));

const pickerVisible = () => mockChildProps.LocationPickerModal.visible;

describe('GroupSearchScreen — iOS permission', () => {
  it('asks for when-in-use location, then searches 25 miles around it', async () => {
    const root = (await render()).root;
    expect(mockRequestPermission.mock.calls).toEqual([
      ['ios.permission.LOCATION_WHEN_IN_USE'],
    ]);
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mockGetCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: false,
      timeout: 30000,
      maximumAge: 300000,
    });
    expect(locationSearches()).toEqual([{...HERE, radius: 25}]);
    expect(texts(root)).toContain(
      'Showing groups within 25 miles of your location',
    );
    expect(texts(root)).not.toContain(DENIED);
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(pickerVisible()).toBe(false);
    expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  });

  it('offers Settings or a manual search when permission is blocked', async () => {
    mockRequestPermission.mockResolvedValue('blocked');
    const root = (await render()).root;
    expect(alertTitles()).toEqual([
      'Location Permission Required',
      'Location Error',
    ]);
    const [title, message, buttons] = alertSpy().mock.calls[0];
    expect([title, message]).toEqual([
      'Location Permission Required',
      'Please enable location access in Settings to find groups near you.',
    ]);
    expect(
      buttons.map((b: {text: string; style?: string}) => [b.text, b.style]),
    ).toEqual([
      ['Open Settings', undefined],
      ['Search Manually', 'cancel'],
    ]);
    expect(alertSpy().mock.calls[1]).toEqual(LOCATION_ERROR_ALERT);
    expect(texts(root)).toContain(BLOCKED);
    expect(texts(root)).toContain('Search for recovery groups');
    expect(pickerVisible()).toBe(false);
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(locationSearches()).toEqual([]);

    await pressAlertButton(0, 'Open Settings');
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    await pressAlertButton(0, 'Search Manually');
    expect(pickerVisible()).toBe(true);
  });

  it.each(['denied', 'unavailable'])(
    'opens the location picker when permission is %s',
    async result => {
      mockRequestPermission.mockResolvedValue(result);
      const root = (await render()).root;
      expect(texts(root)).toContain(DENIED);
      expect(pickerVisible()).toBe(true);
      expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
      expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    },
  );

  it('shows a generic error when the request throws', async () => {
    mockRequestPermission.mockRejectedValue(new Error('boom'));
    const root = (await render()).root;
    expect(texts(root)).toContain(REQUEST_FAILED);
    expect(pickerVisible()).toBe(false);
    expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
    expect(console.warn).toHaveBeenCalled();
  });
});

describe('GroupSearchScreen — Android permission', () => {
  beforeEach(() => onPlatform('android'));

  it('asks for fine location with the rationale, then searches', async () => {
    await render();
    expect((PermissionsAndroid.request as jest.Mock).mock.calls).toEqual([
      [
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Access Required',
          message:
            'This app needs to access your location to find nearby groups.',
          buttonPositive: 'OK',
          buttonNegative: 'Not Now',
        },
      ],
    ]);
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(locationSearches()).toEqual([{...HERE, radius: 25}]);
  });

  it.each(['denied', 'never_ask_again'])(
    'opens the location picker when the answer is %s',
    async answer => {
      (PermissionsAndroid.request as jest.Mock).mockResolvedValue(answer);
      const root = (await render()).root;
      expect(texts(root)).toContain(DENIED);
      expect(pickerVisible()).toBe(true);
      expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
      expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    },
  );

  it('shows a generic error when the request throws', async () => {
    (PermissionsAndroid.request as jest.Mock).mockRejectedValue(
      new Error('boom'),
    );
    const root = (await render()).root;
    expect(texts(root)).toContain(REQUEST_FAILED);
    expect(pickerVisible()).toBe(false);
    expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
  });
});

describe('GroupSearchScreen — geolocation', () => {
  it('treats error code 1 as a denial and opens the picker', async () => {
    mockState.position = {errorCode: 1};
    const root = (await render()).root;
    expect(texts(root)).toContain(DENIED);
    expect(pickerVisible()).toBe(true);
    expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
    expect(locationSearches()).toEqual([]);
  });

  it.each([2, 3])(
    'asks for a manual search on error code %s without opening the picker',
    async errorCode => {
      mockState.position = {errorCode};
      const root = (await render()).root;
      expect(texts(root)).toContain(UNAVAILABLE);
      expect(pickerVisible()).toBe(false);
      expect(alertSpy().mock.calls).toEqual([LOCATION_ERROR_ALERT]);
    },
  );

  it('waits quietly while the position has not arrived', async () => {
    mockState.position = null;
    const root = (await render()).root;
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Find Groups',
        'Search for recovery groups',
        'Search for a location to find groups',
      ]),
    );
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(locationSearches()).toEqual([]);
    expect(
      root.findAll(n => n.props.testID === 'group-search-input').length,
    ).toBeGreaterThan(0);
  });

  it('the banner button opens the location picker', async () => {
    mockState.position = {errorCode: 2};
    const root = (await render()).root;
    // The banner's "Search Location" renders before the location chip's.
    const buttons = root.findAll(
      n => n.type === 'Text' && n.props.children === 'Search Location',
    );
    expect(buttons).toHaveLength(2);
    expect(pressableOf(buttons[0])).not.toBe(pressableOf(buttons[1]));
    await press(buttons[0]);
    expect(pickerVisible()).toBe(true);
  });

  it('keeps the banner after a picked location while the device location is unknown', async () => {
    mockState.position = {errorCode: 2};
    const root = (await render()).root;
    expect(texts(root)).toContain(UNAVAILABLE);
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    // A picked location does not clear the error: the banner stays because
    // the device location is still unknown.
    expect(texts(root)).toContain(UNAVAILABLE);
  });
});

describe('GroupSearchScreen — privacy', () => {
  const leaks = (out: string[]) =>
    out.filter(line =>
      ['40.1', '-75.2', '39.8', '-89.6', 'Springfield'].some(s =>
        line.includes(s),
      ),
    );

  it('never logs coordinates or addresses', async () => {
    await render();
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    expect(leaks(consoleOutput())).toEqual([]);
  });

  it('never logs coordinates on a geolocation failure', async () => {
    mockState.position = {errorCode: 2};
    await render();
    expect(leaks(consoleOutput())).toEqual([]);
  });
});
