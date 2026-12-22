/**
 * The Meetings tab's filter chips stay pill-shaped (RN 0.88 upgrade).
 *
 * On the iOS 27 simulator the type and day chip rows rendered as tall boxes:
 * each horizontal ScrollView took extra height and the chips (default
 * alignItems: 'stretch') stretched to fill it. The rows don't grow and the
 * chips are centred.
 */
import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../../store', () => ({
  useAppDispatch: () => jest.fn(() => ({unwrap: () => Promise.resolve([])})),
  useAppSelector: (selector: (s: object) => unknown) =>
    selector({meetings: {filteredIds: []}}),
}));
jest.mock('../../../store/slices/meetingsSlice', () => ({
  setUserLocation: jest.fn(() => ({type: 'meetings/setLocation'})),
  fetchMeetings: jest.fn(() => ({type: 'meetings/fetch'})),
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
  return {__esModule: true, default: View, Marker: View};
});
jest.mock('@react-native-community/geolocation', () => ({
  getCurrentPosition: jest.fn(),
  requestAuthorization: jest.fn(),
}));

import MeetingFinderScreen from '../MeetingFinderScreen';

it('keeps the horizontal chip rows from growing and centres the chips', async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MeetingFinderScreen />);
  });
  const rows = tree!.root
    .findAllByType(ScrollView)
    .filter(s => s.props.horizontal);

  expect(rows).toHaveLength(2);
  rows.forEach(row => {
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({flexGrow: 0});
    expect(StyleSheet.flatten(row.props.contentContainerStyle)).toMatchObject({
      alignItems: 'center',
    });
  });
});
