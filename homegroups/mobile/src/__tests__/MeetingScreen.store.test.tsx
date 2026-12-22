/**
 * MeetingScreen against a real meetings reducer, so the screen re-renders as
 * the store changes: meetings landing after mount, and a refetch replacing a
 * locally filtered list. Only the network edge (findMeetings) is stubbed.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';

jest.mock('../store', () => {
  const redux = jest.requireActual('react-redux');
  return {useAppSelector: redux.useSelector, useAppDispatch: redux.useDispatch};
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn()}),
}));
const mockGetCurrentPosition = jest.fn();
jest.mock('@react-native-community/geolocation', () => ({
  __esModule: true,
  default: {
    getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  },
}));
const mockFindMeetings = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: () => mockFindMeetings,
    }),
  ),
);
jest.mock('../components/groups/LocationPicker', () => () => null);
jest.mock('../components/common/OfflineBanner', () => () => null);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import meetingsReducer from '../store/slices/meetingsSlice';
import MeetingsScreen from '../screens/meetings/MeetingScreen';

jest.setTimeout(20000);

const base = {type: 'AA', day: 'monday', time: '19:00'};
const MEETINGS = [
  {...base, id: 'a', name: 'Sunrise Serenity'},
  {...base, id: 'b', name: 'Night Owls'},
  {...base, id: 'c', name: 'Big Book', online: true},
];
const ALL_CARDS = ['meeting-card-a', 'meeting-card-b', 'meeting-card-c'];

const flush = () => new Promise(resolve => setImmediate(resolve));
let tree: renderer.ReactTestRenderer | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mockGetCurrentPosition.mockImplementation(success =>
    success({coords: {latitude: 40, longitude: -75}}),
  );
  mockFindMeetings.mockResolvedValue({data: MEETINGS});
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});

async function render() {
  const store = configureStore({reducer: {meetings: meetingsReducer}});
  await act(async () => {
    tree = renderer.create(
      <Provider store={store}>
        <MeetingsScreen />
      </Provider>,
    );
    await flush();
  });
  return tree!.root;
}

const settle = () =>
  act(async () => {
    await flush();
    await flush();
  });
const cards = (root: ReactTestInstance) =>
  root
    .findAll(n => /^meeting-card-/.test(String(n.props.testID)))
    .map(n => n.props.testID as string)
    .filter((id, i, all) => all.indexOf(id) === i);
const search = (root: ReactTestInstance) =>
  root.findAll(n => n.props.testID === 'meetings-search-input')[0];
const press = (root: ReactTestInstance, id: string) =>
  act(() => root.findAll(n => n.props.testID === id)[0].props.onPress());

describe('MeetingScreen with a real store', () => {
  it('shows meetings that land after mount, asking for one fix only', async () => {
    const root = await render();
    await settle();
    expect(cards(root)).toEqual(ALL_CARDS);
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mockFindMeetings).toHaveBeenCalledTimes(1);
  });

  it('ignores a search typed before the meetings landed', async () => {
    let land!: (value: {data: typeof MEETINGS}) => void;
    mockFindMeetings.mockReturnValue(new Promise(resolve => (land = resolve)));
    const root = await render();
    act(() => search(root).props.onChangeText('owls'));
    await act(async () => {
      land({data: MEETINGS});
      await flush();
    });
    expect(search(root).props.value).toBe('owls');
    expect(cards(root)).toEqual(ALL_CARDS);
  });

  it('filters locally as the search changes', async () => {
    const root = await render();
    await settle();
    act(() => search(root).props.onChangeText('owls'));
    expect(cards(root)).toEqual(['meeting-card-b']);
  });

  it('Apply refetches and the new list drops the local search', async () => {
    const root = await render();
    await settle();
    act(() => search(root).props.onChangeText('owls'));
    press(root, 'meetings-filter-button');
    press(root, 'meetings-filter-apply-button');
    await settle();
    expect(mockFindMeetings).toHaveBeenCalledTimes(2);
    expect(search(root).props.value).toBe('owls');
    expect(cards(root)).toEqual(ALL_CARDS);
  });

  it('a refetch also drops the format filter', async () => {
    const root = await render();
    await settle();
    press(root, 'meetings-filter-button');
    press(root, 'filter-online-button');
    expect(cards(root)).toEqual(['meeting-card-a', 'meeting-card-b']);
    press(root, 'meetings-filter-apply-button');
    await settle();
    expect(cards(root)).toEqual(ALL_CARDS);
  });
});
