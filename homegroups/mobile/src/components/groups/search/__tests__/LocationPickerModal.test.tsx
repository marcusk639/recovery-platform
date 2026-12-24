/**
 * The location search modal (Find a Group, onboarding group search, the
 * Meetings tab) already puts the picker at the top of the screen, so it
 * searches inline rather than opening a second full-screen search. Its own
 * SafeAreaProvider keeps the header below the status bar (a Modal renders
 * outside the app's provider, so the header sat under the clock).
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import LocationPicker from '../../LocationPicker';
import LocationPickerModal from '../LocationPickerModal';

jest.mock('react-native-maps', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: View,
    Marker: View,
    PROVIDER_GOOGLE: 'google',
  };
});

it('searches inline inside its own safe-area provider', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <LocationPickerModal
        visible
        onClose={jest.fn()}
        onLocationSelect={jest.fn()}
      />,
    );
  });
  expect(tree.root.findByType(LocationPicker).props.inlineSearch).toBe(true);
  expect(tree.root.findAllByType(SafeAreaProvider)).toHaveLength(1);
});
