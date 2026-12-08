import {TouchableOpacity} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  HERE,
  PICKED,
  act,
  callChild,
  group,
  iconNames,
  locationSearches,
  mockDispatch,
  mockState,
  pressText,
  render,
  resetState,
  setUp,
  textNode,
  texts,
} from './groupSearchHarness';

// Characterization tests: pin the type filter and the radius filter.
setUp();

const AT_PICKED = {latitude: PICKED.latitude, longitude: PICKED.longitude};
const modals = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Modal');
const openSheet = (root: ReactTestInstance) => {
  const visible = modals(root).filter(m => m.props.visible === true);
  expect(visible).toHaveLength(1);
  return visible[0];
};
const groupNames = (root: ReactTestInstance) =>
  texts(root).filter(t => t.startsWith('Group '));

/**
 * Option rows of an open sheet: [label, icon names, highlighted]. A row is a
 * pressable whose style is the [base, active] pair.
 */
const rows = (sheet: ReactTestInstance) =>
  sheet
    .findAll(n => n.type === TouchableOpacity && Array.isArray(n.props.style))
    .map(row => [
      texts(row).join(''),
      iconNames(row),
      Boolean(row.props.style[1]),
    ]);

describe('GroupSearchScreen — type filter', () => {
  const groups = [
    group({id: 'a', name: 'Group AA', type: 'AA'}),
    group({id: 'n', name: 'Group NA', type: 'NA'}),
    group({id: 'i', name: 'Group IOP', type: 'IOP'}),
    group({id: 'c', name: 'Group CR', type: 'Celebrate Recovery'}),
  ];

  it('lists the five options with their icons, All selected', async () => {
    const root = (await render()).root;
    expect(modals(root).map(m => m.props.visible)).toEqual([false, false]);
    await pressText(root, 'All Types');
    const sheet = openSheet(root);
    expect(sheet.props.animationType).toBe('slide');
    expect(sheet.props.transparent).toBe(true);
    expect(texts(sheet)[0]).toBe('Group Type');
    expect(rows(sheet)).toEqual([
      ['All', ['filter-variant-remove', 'check'], true],
      ['AA', ['alpha-a'], false],
      ['NA', ['alpha-n'], false],
      ['Celebrate Recovery', ['party-popper'], false],
      ['Custom', ['cog'], false],
    ]);
  });

  it('filters by exact type and relabels the button', async () => {
    resetState({nearbyGroups: groups});
    const root = (await render()).root;
    expect(groupNames(root)).toHaveLength(4);
    await pressText(root, 'All Types');
    await pressText(openSheet(root), 'NA');
    expect(modals(root).map(m => m.props.visible)).toEqual([false, false]);
    expect(groupNames(root)).toEqual(['Group NA']);
    expect(texts(root)).toContain('NA');
    expect(texts(root)).not.toContain('All Types');

    await pressText(root, 'NA');
    expect(rows(openSheet(root))[2]).toEqual([
      'NA',
      ['alpha-n', 'check'],
      true,
    ]);
    await pressText(openSheet(root), 'Celebrate Recovery');
    expect(groupNames(root)).toEqual(['Group CR']);
  });

  it('only shows types outside the list (e.g. IOP) under All', async () => {
    resetState({nearbyGroups: groups});
    const root = (await render()).root;
    await pressText(root, 'All Types');
    await pressText(openSheet(root), 'Custom');
    expect(texts(root)).toContain('No groups match your current filters');
    await pressText(root, 'Custom');
    await pressText(openSheet(root), 'All');
    expect(groupNames(root)).toContain('Group IOP');
    expect(texts(root)).toContain('All Types');
  });

  it('combines the type filter with the text query', async () => {
    resetState({
      nearbyGroups: [...groups, group({id: 'a2', name: 'Group AA Two'})],
    });
    const root = (await render()).root;
    await pressText(root, 'All Types');
    await pressText(openSheet(root), 'AA');
    const [input] = root.findAll(
      n => n.props.testID === 'group-search-input' && n.type === 'TextInput',
    );
    await act(async () => input.props.onChangeText('two'));
    expect(groupNames(root)).toEqual(['Group AA Two']);
  });

  it.each(
    ['All Types', '25 miles'].flatMap(chip =>
      ['close icon', 'overlay', 'back button'].map(how => [chip, how]),
    ),
  )('the %s sheet closes without a change from the %s', async (chip, how) => {
    const root = (await render()).root;
    await pressText(root, chip);
    const sheet = openSheet(root);
    mockDispatch.mockClear();
    await act(async () => {
      if (how === 'close icon') {
        const close = sheet.findAll(
          n => n.type === 'Icon' && n.props.name === 'close',
        )[0];
        let p = close.parent;
        while (p && !p.props.onPress) {
          p = p.parent;
        }
        p!.props.onPress();
      } else if (how === 'overlay') {
        sheet.findAll(n => n.props.activeOpacity === 1)[0].props.onPress();
      } else {
        sheet.props.onRequestClose();
      }
    });
    expect(modals(root).map(m => m.props.visible)).toEqual([false, false]);
    expect(texts(root)).toEqual(
      expect.arrayContaining(['All Types', '25 miles']),
    );
    expect(locationSearches()).toEqual([]);
  });
});

describe('GroupSearchScreen — radius filter', () => {
  it('is hidden until there is a location', async () => {
    mockState.position = null;
    const root = (await render()).root;
    expect(texts(root)).not.toContain('25 miles');
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    expect(texts(root)).toContain('25 miles');
  });

  it('lists five radii with 25 selected', async () => {
    const root = (await render()).root;
    expect(iconNames(textNode(root, '25 miles').parent!.parent!)).toEqual([
      'map-marker-radius',
    ]);
    await pressText(root, '25 miles');
    const sheet = openSheet(root);
    expect(texts(sheet)[0]).toBe('Search Radius');
    expect(rows(sheet)).toEqual([
      ['5 miles', ['map-marker-radius'], false],
      ['10 miles', ['map-marker-radius'], false],
      ['25 miles', ['map-marker-radius', 'check'], true],
      ['50 miles', ['map-marker-radius'], false],
      ['100 miles', ['map-marker-radius'], false],
    ]);
  });

  // Quirk kept as-is: the press handler searches and the radius effect then
  // searches again, so one pick sends two identical requests.
  it('searches the device location twice with the new radius', async () => {
    const root = (await render()).root;
    mockDispatch.mockClear();
    await pressText(root, '25 miles');
    await pressText(openSheet(root), '50 miles');
    expect(locationSearches()).toEqual([
      {...HERE, radius: 50},
      {...HERE, radius: 50},
    ]);
    expect(modals(root).map(m => m.props.visible)).toEqual([false, false]);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        '50 miles',
        'Showing groups within 50 miles of your location',
        'No groups found within 50 miles',
      ]),
    );
  });

  it('searches a picked location with the new radius', async () => {
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    mockDispatch.mockClear();
    await pressText(root, '25 miles');
    await pressText(openSheet(root), '5 miles');
    expect(locationSearches()).toEqual([
      {...AT_PICKED, radius: 5},
      {...AT_PICKED, radius: 5},
    ]);
  });

  it('re-picking the current radius searches once', async () => {
    const root = (await render()).root;
    mockDispatch.mockClear();
    await pressText(root, '25 miles');
    await pressText(openSheet(root), '25 miles');
    expect(locationSearches()).toEqual([{...HERE, radius: 25}]);
  });
});
