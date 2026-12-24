/**
 * Every place search in the app goes through PlacesAutocomplete, so its
 * configuration decides what the dropdown shows.
 *
 * - No `types` filter: with types=address, "Austin" listed only streets named
 *   Austin and a venue ("St Patrick's Cathedral") never matched. Cities,
 *   venues and addresses all have to come back.
 * - The list sits in the layout under the input instead of floating, and taps
 *   reach it while the keyboard is open.
 */
import React from 'react';
import {StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {GooglePlacesAutocomplete} from 'react-native-google-places-autocomplete';
import PlacesAutocomplete from '../PlacesAutocomplete';
import {PLACES_PROXY_URL} from '../placesConfig';

const render = (onSelect = jest.fn()) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<PlacesAutocomplete onSelect={onSelect} />);
  });
  return {
    props: tree.root.findByType(GooglePlacesAutocomplete).props,
    onSelect,
  };
};

describe('PlacesAutocomplete', () => {
  it('searches every kind of place through the proxy', () => {
    const {props} = render();
    expect(props.query).not.toHaveProperty('types');
    expect(props.query.key).toBe('proxied');
    expect(props.requestUrl).toEqual({
      useOnPlatform: 'all',
      url: PLACES_PROXY_URL,
    });
    expect(PLACES_PROXY_URL).toMatch(/\/googlePlacesProxy$/);
    expect(props.fetchDetails).toBe(true);
    expect(props.minLength).toBe(2);
  });

  it('keeps the dropdown in the layout and tappable with the keyboard open', () => {
    const {props} = render();
    expect(props.keyboardShouldPersistTaps).toBe('always');
    const listView = StyleSheet.flatten(props.styles.listView);
    expect(listView.position).not.toBe('absolute');
  });

  it('passes the picked place to onSelect', () => {
    const {props, onSelect} = render();
    act(() =>
      props.onPress(
        {description: 'Austin, TX, USA'},
        {
          formatted_address: 'Austin, TX, USA',
          name: 'Austin',
          geometry: {location: {lat: 30.27, lng: -97.74}},
        },
      ),
    );
    expect(onSelect).toHaveBeenCalledWith({
      address: 'Austin, TX, USA',
      latitude: 30.27,
      longitude: -97.74,
      placeName: 'Austin',
    });
  });

  it('ignores a pick that came back without coordinates', () => {
    const {props, onSelect} = render();
    act(() => props.onPress({description: 'Austin'}, null));
    act(() => props.onPress({description: 'Austin'}, {formatted_address: 'x'}));
    expect(onSelect).not.toHaveBeenCalled();
  });
});
