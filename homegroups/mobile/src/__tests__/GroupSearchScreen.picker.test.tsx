import type {ReactTestInstance} from 'react-test-renderer';
import {
  HERE,
  PICKED,
  alertTitles,
  callChild,
  locationSearches,
  mockChildProps,
  mockDispatch,
  mockRequestPermission,
  mockState,
  pressText,
  render,
  setUp,
  textNode,
  texts,
} from './groupSearchHarness';

// Characterization tests: pin the location picker, the truncated place
// labels and the "Use my location" reset.
setUp();

const AT_PICKED = {latitude: PICKED.latitude, longitude: PICKED.longitude};
const openSheet = (root: ReactTestInstance) => {
  const visible = root.findAll(n => n.type === 'Modal' && n.props.visible);
  expect(visible).toHaveLength(1);
  return visible[0];
};

describe('GroupSearchScreen — location picker', () => {
  it('passes its fixed labels and starts closed with no address', async () => {
    await render();
    const props = mockChildProps.LocationPickerModal;
    expect(props).toMatchObject({
      visible: false,
      title: 'Search Location',
      label: 'Search for groups near...',
      initialAddress: undefined,
    });
  });

  it('opens from the location chip and closes from onClose', async () => {
    const root = (await render()).root;
    await pressText(root, 'Search Location');
    expect(mockChildProps.LocationPickerModal.visible).toBe(true);
    await callChild('LocationPickerModal', 'onClose');
    expect(mockChildProps.LocationPickerModal.visible).toBe(false);
  });

  // Quirk kept as-is: the shared hook searches with its own 25-mile default,
  // then the screen's effect searches again with the chosen radius.
  it('searches a picked place with 25 miles, then the chosen radius', async () => {
    const root = (await render()).root;
    await pressText(root, '25 miles');
    await pressText(openSheet(root), '100 miles');
    await pressText(root, 'Search Location');
    mockDispatch.mockClear();
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    expect(locationSearches()).toEqual([
      {...AT_PICKED, radius: 25},
      {...AT_PICKED, radius: 100},
    ]);
    expect(mockChildProps.LocationPickerModal.visible).toBe(false);
    expect(mockChildProps.LocationPickerModal.initialAddress).toBe(
      PICKED.address,
    );
  });

  it('shows the truncated place in the header and the chip', async () => {
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    const shown = texts(root);
    expect(shown).toEqual(
      expect.arrayContaining([
        'Showing groups near Springfield Communit...',
        'Springfield Com...',
        'Use my location',
      ]),
    );
    expect(shown).not.toContain('Search Location');
    const chip = textNode(root, 'Springfield Com...');
    expect(chip.props.numberOfLines).toBe(1);
  });

  it('shows short place names whole', async () => {
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', {
      ...PICKED,
      address: 'Erie, PA',
    });
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Showing groups near Erie', 'Erie']),
    );
  });
});

describe('GroupSearchScreen — use my location', () => {
  it('drops the picked place, asks again and searches the device', async () => {
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    mockDispatch.mockClear();
    await pressText(root, 'Use my location');
    expect(mockRequestPermission).toHaveBeenCalledTimes(2);
    // Quirk kept as-is: one search from the reset, one when the re-read
    // device position lands as a new object with the same coordinates.
    expect(locationSearches()).toEqual([
      {...HERE, radius: 25},
      {...HERE, radius: 25},
    ]);
    const shown = texts(root);
    expect(shown).toEqual(
      expect.arrayContaining([
        'Showing groups within 25 miles of your location',
        'Search Location',
      ]),
    );
    expect(shown).not.toContain('Use my location');
    expect(mockChildProps.LocationPickerModal.initialAddress).toBeUndefined();
  });

  it('clears an old location error when the device location arrives', async () => {
    mockState.position = {errorCode: 2};
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    mockState.position = HERE;
    await pressText(root, 'Use my location');
    expect(texts(root)).not.toContain(
      'Unable to get your location. Please search manually.',
    );
    expect(locationSearches()).toContainEqual({...HERE, radius: 25});
  });

  it('repeats the Location Error alert while the device location is unknown', async () => {
    mockRequestPermission.mockResolvedValue('denied');
    const root = (await render()).root;
    expect(alertTitles()).toEqual(['Location Error']);
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    expect(alertTitles()).toEqual(['Location Error']);
    await pressText(root, 'Use my location');
    expect(alertTitles()).toEqual(['Location Error', 'Location Error']);
  });
});
