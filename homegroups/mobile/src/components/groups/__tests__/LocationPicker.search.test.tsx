/**
 * Where LocationPicker sits in a form (create group, meeting form, group
 * settings), its field is low on the screen: an inline dropdown opened under
 * the keyboard and was never seen. In a form the field opens a full-screen
 * place search instead; the search modals, which already put the picker at
 * the top, keep it inline (inlineSearch).
 */
import React from 'react';
import {Modal, Text} from 'react-native';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
import {GooglePlacesAutocomplete} from 'react-native-google-places-autocomplete';
import LocationPicker from '../LocationPicker';

jest.mock('react-native-maps', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: View,
    Marker: View,
    PROVIDER_GOOGLE: 'google',
  };
});

const austin = {
  formatted_address: 'Austin, TX, USA',
  name: 'Austin',
  geometry: {location: {lat: 30.27, lng: -97.74}},
};

const render = (
  props: {inlineSearch?: boolean; initialAddress?: string} = {},
) => {
  const onLocationSelect = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <LocationPicker onLocationSelect={onLocationSelect} {...props} />,
    );
  });
  return {tree, onLocationSelect};
};

const searchField = (tree: ReactTestRenderer) =>
  tree.root.findAll(n => n.props.testID === 'location-search-field')[0];
const placeModal = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    n => n.type === Modal && n.props.testID === 'place-search-modal',
  )[0];
const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => t.props.children);

describe('LocationPicker in a form', () => {
  it('shows a search field, not an inline dropdown', () => {
    const {tree} = render();
    expect(searchField(tree)).toBeDefined();
    expect(texts(tree)).toContain('Search for a location');
    expect(placeModal(tree).props.visible).toBe(false);
  });

  it('opens the full-screen place search when the field is tapped', () => {
    const {tree} = render();
    act(() => searchField(tree).props.onPress());
    const modal = placeModal(tree);
    expect(modal.props.visible).toBe(true);
    const autocomplete = modal.findByType(GooglePlacesAutocomplete);
    expect(autocomplete.props.textInputProps.autoFocus).toBe(true);
  });

  it('applies the picked place and closes the search', () => {
    const {tree, onLocationSelect} = render();
    act(() => searchField(tree).props.onPress());
    act(() =>
      placeModal(tree)
        .findByType(GooglePlacesAutocomplete)
        .props.onPress({description: 'Austin, TX, USA'}, austin),
    );
    expect(onLocationSelect).toHaveBeenCalledWith({
      address: 'Austin, TX, USA',
      latitude: 30.27,
      longitude: -97.74,
      placeName: 'Austin',
    });
    expect(placeModal(tree).props.visible).toBe(false);
    expect(texts(tree)).toContain('Austin, TX, USA');
  });

  it('shows an existing address in the field', () => {
    const {tree} = render({initialAddress: '1 Main St, Springfield'});
    expect(searchField(tree).findByType(Text).props.children).toBe(
      '1 Main St, Springfield',
    );
  });
});

describe('LocationPicker in a search modal (inlineSearch)', () => {
  it('renders the autocomplete inline, with no field or nested modal', () => {
    const {tree, onLocationSelect} = render({inlineSearch: true});
    expect(searchField(tree)).toBeUndefined();
    expect(placeModal(tree)).toBeUndefined();
    act(() =>
      tree.root
        .findByType(GooglePlacesAutocomplete)
        .props.onPress({description: 'Austin, TX, USA'}, austin),
    );
    expect(onLocationSelect).toHaveBeenCalledWith(
      expect.objectContaining({address: 'Austin, TX, USA', latitude: 30.27}),
    );
  });
});
