/**
 * LocationPicker's two reverseGeocodeLocation callables (current location and
 * map-pin drag) against the normalized Firebase operation log: name, payload,
 * and what reaches onLocationSelect for a result, an empty result and a
 * failure.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d-2), written
 * on the namespaced code (functions instance from services/firebase/config).
 * The current-location path passes the placeName state from before the call
 * (a stale closure), so it is pinned as undefined.
 */
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-community/geolocation', () => {
  const getCurrentPosition = jest.fn();
  return {__esModule: true, default: {getCurrentPosition}, getCurrentPosition};
});
// The jest.setup.js mock has no __esModule flag, so its default import (MapView)
// is the module object.
jest.mock('react-native-maps', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: View,
    Marker: View,
    PROVIDER_GOOGLE: 'google',
  };
});
// The jest.setup.js mock forwards the ref to a View; the picker calls
// setAddressText on it.
jest.mock('react-native-google-places-autocomplete', () => {
  const mockReact = require('react');
  return {
    GooglePlacesAutocomplete: mockReact.forwardRef(
      (_props: unknown, ref: any) => {
        mockReact.useImperativeHandle(ref, () => ({setAddressText: () => {}}));
        return null;
      },
    ),
  };
});

import React from 'react';
import {Text} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import Geolocation from '@react-native-community/geolocation';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import LocationPicker from '../LocationPicker';

const getCurrentPosition = Geolocation.getCurrentPosition as jest.Mock;
const flush = () => new Promise(resolve => setImmediate(resolve));

const geocode = (types: string[]) => ({
  results: [
    {
      formatted_address: '1 Main St, Springfield',
      address_components: [
        {types: ['street_number'], long_name: '1'},
        {types, long_name: 'Fellowship Hall'},
      ],
    },
  ],
});

let onLocationSelect: jest.Mock;

beforeEach(() => {
  resetOpLog();
  onLocationSelect = jest.fn();
  getCurrentPosition.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const render = async (props: Record<string, unknown> = {}) => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <LocationPicker onLocationSelect={onLocationSelect} {...props} />,
    );
  });
  return tree;
};

const pressCurrentLocation = async (tree: renderer.ReactTestRenderer) => {
  const label = tree.root
    .findAllByType(Text)
    .find(t => t.props.children === 'Use Current Location');
  let node: ReactTestInstance | null = label ?? null;
  while (node && !node.props.onPress) {
    node = node.parent;
  }
  await act(async () => {
    node!.props.onPress();
    await flush();
    await flush();
  });
};

const dragMarker = async (
  tree: renderer.ReactTestRenderer,
  coordinate: {latitude: number; longitude: number},
) => {
  const marker = tree.root.find(n => typeof n.props.onDragEnd === 'function');
  await act(async () => {
    await marker.props.onDragEnd({nativeEvent: {coordinate}});
    await flush();
  });
};

describe('current location', () => {
  beforeEach(() => {
    getCurrentPosition.mockImplementation(success =>
      success({coords: {latitude: 40.1, longitude: -75.2}}),
    );
  });

  it('calls reverseGeocodeLocation with the coordinates and reports the address', async () => {
    seedCall('reverseGeocodeLocation', geocode(['point_of_interest']));
    const tree = await render();

    await pressCurrentLocation(tree);

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'reverseGeocodeLocation',
        data: {latitude: 40.1, longitude: -75.2},
      },
    ]);
    expect(onLocationSelect).toHaveBeenCalledTimes(1);
    expect(onLocationSelect).toHaveBeenCalledWith({
      address: '1 Main St, Springfield',
      latitude: 40.1,
      longitude: -75.2,
      placeName: undefined,
    });
  });

  it('reports nothing for an empty result', async () => {
    seedCall('reverseGeocodeLocation', {results: []});
    const tree = await render();

    await pressCurrentLocation(tree);

    expect(getOpLog()).toHaveLength(1);
    expect(onLocationSelect).not.toHaveBeenCalled();
  });

  it('reports nothing when the callable fails', async () => {
    failNext('call', new Error('internal'), 'reverseGeocodeLocation');
    const tree = await render();

    await pressCurrentLocation(tree);

    expect(getOpLog()).toHaveLength(1);
    expect(onLocationSelect).not.toHaveBeenCalled();
  });
});

describe('map-pin drag', () => {
  const initial = {
    initialAddress: 'Old address',
    initialLocation: {latitude: 1, longitude: 2},
  };

  it('calls reverseGeocodeLocation with the dropped coordinates and reports the place', async () => {
    seedCall('reverseGeocodeLocation', geocode(['premise']));
    const tree = await render(initial);

    await dragMarker(tree, {latitude: 40.3, longitude: -75.4});

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'reverseGeocodeLocation',
        data: {latitude: 40.3, longitude: -75.4},
      },
    ]);
    expect(onLocationSelect).toHaveBeenCalledWith({
      address: '1 Main St, Springfield',
      latitude: 40.3,
      longitude: -75.4,
      placeName: 'Fellowship Hall',
    });
  });

  it('reports no placeName when no component matches', async () => {
    seedCall('reverseGeocodeLocation', geocode(['route']));
    const tree = await render(initial);

    await dragMarker(tree, {latitude: 40.3, longitude: -75.4});

    expect(onLocationSelect).toHaveBeenCalledWith(
      expect.objectContaining({placeName: undefined}),
    );
  });

  it('reports nothing when the callable fails', async () => {
    failNext('call', new Error('internal'), 'reverseGeocodeLocation');
    const tree = await render(initial);

    await dragMarker(tree, {latitude: 40.3, longitude: -75.4});

    expect(getOpLog()).toHaveLength(1);
    expect(onLocationSelect).not.toHaveBeenCalled();
  });
});
