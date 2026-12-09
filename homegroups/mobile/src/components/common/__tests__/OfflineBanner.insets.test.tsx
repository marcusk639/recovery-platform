/**
 * The offline banner clears the Android status bar (RN 0.88 upgrade, Task 10).
 *
 * It is pinned to top: 0. Under Android edge-to-edge the app draws under the
 * status bar, so the fixed Android paddingTop left the banner text there.
 */
import React from 'react';
import {Platform, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../../hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({isOffline: true}),
}));

// The module object itself, so the spy reaches the component's import.
const safeArea = require('react-native-safe-area-context');
const INSETS = {top: 40, right: 0, bottom: 0, left: 0};

const originalOS = Platform.OS;
Platform.OS = 'android';
const OfflineBanner = require('../OfflineBanner').default;
afterAll(() => {
  Platform.OS = originalOS;
});

beforeEach(() => {
  jest.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(INSETS);
});
afterEach(() => jest.restoreAllMocks());

it.each([false, true])(
  'pads the Android banner below the status bar (compact: %s)',
  async compact => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<OfflineBanner compact={compact} />);
    });
    const container = tree!.root.findAll(
      n => typeof n.type !== 'string' && n.props.style !== undefined,
    )[0];

    expect(
      StyleSheet.flatten(container.props.style).paddingTop,
    ).toBeGreaterThanOrEqual(INSETS.top);
  },
);
