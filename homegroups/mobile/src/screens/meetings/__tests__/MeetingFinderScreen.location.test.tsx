/**
 * The Meetings tab used to search only from GPS, once, on mount: with
 * location off or slow the list stayed empty, and the search box ("City, zip,
 * or name...") only filtered meetings already loaded, so typing a city found
 * nothing. A location chip now opens the shared place search and fetches the
 * meetings near the picked place, and a failed GPS fix offers that search
 * instead of an empty list.
 */
import React from 'react';
import {ScrollView, StyleSheet, Text} from 'react-native';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
import Geolocation from '@react-native-community/geolocation';
import LocationPickerModal from '../../../components/groups/search/LocationPickerModal';

const mockDispatch = jest.fn((action: unknown) => action);
jest.mock('../../../store', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (s: object) => unknown) =>
    selector({meetings: {filteredIds: []}}),
}));
jest.mock('../../../store/slices/meetingsSlice', () => ({
  setUserLocation: jest.fn(() => ({type: 'meetings/setLocation'})),
  fetchMeetings: jest.fn((args: unknown) => ({type: 'meetings/fetch', args})),
  filterMeetings: jest.fn(() => ({type: 'meetings/filter'})),
  toggleFavoriteMeeting: jest.fn(() => ({type: 'meetings/fav'})),
  selectFilteredMeetings: () => [],
  selectMeetingsStatus: () => 'succeeded',
  selectMeetingsError: () => null,
  selectUserLocation: () => null,
  selectFavoriteMeetingsCount: () => 0,
  selectFavoriteIds: () => [],
}));
jest.mock('react-native-maps', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: View,
    Marker: View,
    PROVIDER_GOOGLE: 'google',
  };
});
jest.mock('@react-native-community/geolocation', () => ({
  getCurrentPosition: jest.fn(),
  requestAuthorization: jest.fn(),
}));

import MeetingFinderScreen from '../MeetingFinderScreen';

const getCurrentPosition = Geolocation.getCurrentPosition as jest.Mock;

const austin = {address: 'Austin, TX, USA', latitude: 30.27, longitude: -97.74};

async function render(gps: 'ok' | 'fail') {
  getCurrentPosition.mockImplementation((ok, fail) =>
    gps === 'ok'
      ? ok({coords: {latitude: 40.758, longitude: -73.9855}})
      : fail({code: 2}),
  );
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MeetingFinderScreen />);
  });
  return tree;
}

const byTestID = (tree: ReactTestRenderer, id: string) =>
  tree.root.findAll(
    n => n.props.testID === id && typeof n.type !== 'string',
  )[0];
const fetches = () =>
  mockDispatch.mock.calls
    .map(([a]) => a as {type: string; args?: {location: unknown}})
    .filter(a => a.type === 'meetings/fetch');
const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));

beforeEach(() => {
  mockDispatch.mockClear();
  getCurrentPosition.mockReset();
});

describe('MeetingFinderScreen location search', () => {
  it('fetches meetings near a place picked from the location chip', async () => {
    const tree = await render('ok');
    act(() => byTestID(tree, 'meeting-finder-location-chip').props.onPress());
    const modal = tree.root.findByType(LocationPickerModal);
    expect(modal.props.visible).toBe(true);

    await act(async () => modal.props.onLocationSelect(austin));

    expect(fetches().at(-1)?.args?.location).toEqual({lat: 30.27, lng: -97.74});
    expect(tree.root.findByType(LocationPickerModal).props.visible).toBe(false);
    expect(texts(tree)).toContain('Near Austin, TX, USA');
  });

  it('offers the place search when the GPS fix fails, instead of an empty list', async () => {
    const tree = await render('fail');
    expect(fetches()).toHaveLength(0);
    const choose = byTestID(tree, 'meeting-finder-choose-location');
    expect(choose).toBeDefined();
    act(() => choose.props.onPress());
    expect(tree.root.findByType(LocationPickerModal).props.visible).toBe(true);
  });

  it('keeps a picked place when the GPS fix arrives after it', async () => {
    let deliverFix: (pos: unknown) => void = () => {};
    getCurrentPosition.mockImplementation(ok => {
      deliverFix = ok;
    });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<MeetingFinderScreen />);
    });
    act(() => byTestID(tree, 'meeting-finder-location-chip').props.onPress());
    await act(async () =>
      tree.root.findByType(LocationPickerModal).props.onLocationSelect(austin),
    );
    await act(async () =>
      deliverFix({coords: {latitude: 40.758, longitude: -73.9855}}),
    );

    expect(fetches().at(-1)?.args?.location).toEqual({lat: 30.27, lng: -97.74});
    expect(texts(tree)).toContain('Near Austin, TX, USA');
  });

  it('keeps the picked place when "Use my location" cannot get a fix', async () => {
    const tree = await render('ok');
    act(() => byTestID(tree, 'meeting-finder-location-chip').props.onPress());
    await act(async () =>
      tree.root.findByType(LocationPickerModal).props.onLocationSelect(austin),
    );
    getCurrentPosition.mockImplementation((_ok, fail) => fail({code: 2}));
    await act(async () =>
      byTestID(tree, 'meeting-finder-use-my-location').props.onPress(),
    );

    expect(fetches().at(-1)?.args?.location).toEqual({lat: 30.27, lng: -97.74});
    expect(texts(tree)).toContain('Near Austin, TX, USA');
  });

  it('switches back to the device location when "Use my location" gets a fix', async () => {
    const tree = await render('ok');
    act(() => byTestID(tree, 'meeting-finder-location-chip').props.onPress());
    await act(async () =>
      tree.root.findByType(LocationPickerModal).props.onLocationSelect(austin),
    );
    await act(async () =>
      byTestID(tree, 'meeting-finder-use-my-location').props.onPress(),
    );

    expect(fetches().at(-1)?.args?.location).toEqual({
      lat: 40.758,
      lng: -73.9855,
    });
    expect(texts(tree)).toContain('Near your location');
  });

  it('labels the text box as a filter, not a place search', async () => {
    const tree = await render('ok');
    expect(byTestID(tree, 'meeting-finder-search').props.placeholder).toBe(
      'Filter by name or address',
    );
  });
});

// The chip rows were squeezed by the list below until their labels were
// clipped to a few dashes; they must keep their content height.
it('keeps the filter chip rows from shrinking', async () => {
  const tree = await render('ok');
  const rows = tree.root
    .findAllByType(ScrollView)
    .filter(s => s.props.horizontal);
  expect(rows.length).toBeGreaterThanOrEqual(2);
  rows.forEach(row =>
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({flexShrink: 0}),
  );
});
