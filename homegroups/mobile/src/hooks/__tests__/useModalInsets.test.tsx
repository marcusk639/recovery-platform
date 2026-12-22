/**
 * Insets a Modal's own content must add (RN 0.88 upgrade, Task 10).
 *
 * Under Android edge-to-edge every RN Modal is drawn under the status and
 * navigation bars, so modal headers and bottom sheets add the root insets.
 * iOS page sheets already start below the status bar and its sheets carry
 * their own bottom padding, so iOS gets zeros.
 */
import React from 'react';
import {Platform} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {useModalInsets} from '../useModalInsets';

// The module object itself, so the spy reaches the hook's import.
const safeArea = require('react-native-safe-area-context');

const originalOS = Platform.OS;
beforeEach(() => {
  jest
    .spyOn(safeArea, 'useSafeAreaInsets')
    .mockReturnValue({top: 40, bottom: 48, left: 0, right: 0});
});
afterEach(() => {
  Platform.OS = originalOS;
  jest.restoreAllMocks();
});

const read = () => {
  let result: ReturnType<typeof useModalInsets> | undefined;
  const Probe = () => {
    result = useModalInsets();
    return null;
  };
  act(() => {
    renderer.create(<Probe />);
  });
  return result!;
};

it('returns the root top and bottom insets on Android', () => {
  Platform.OS = 'android';
  expect(read()).toEqual({top: 40, bottom: 48});
});

it('returns zeros on iOS', () => {
  Platform.OS = 'ios';
  expect(read()).toEqual({top: 0, bottom: 0});
});
