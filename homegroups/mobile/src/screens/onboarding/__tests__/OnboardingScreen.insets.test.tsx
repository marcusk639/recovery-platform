/**
 * Onboarding's Skip button clears the status bar (RN 0.88 upgrade, Task 10).
 *
 * Skip is absolutely positioned inside a SafeAreaView. RN 0.72's Yoga offset
 * absolute children by the parent's padding (the safe-area inset); from RN
 * 0.74 Yoga measures `top` from the padding box's outer edge, so a fixed
 * `top: 20` put Skip under the Android status bar, where taps did nothing.
 */
import React from 'react';
import {StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../../store/index', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (s: object) => unknown) =>
    selector({auth: {user: null}}),
}));

import {Platform} from 'react-native';

// The module object itself (not an `import * as` copy), so the spy reaches
// the screen's import.
const safeArea = require('react-native-safe-area-context');

const INSETS = {top: 48, right: 0, bottom: 24, left: 0};

beforeEach(() => {
  jest.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(INSETS);
});

afterEach(() => jest.restoreAllMocks());

// Android is where the fixed offset put Skip under the status bar. Styles are
// built at module load, so set the platform before requiring the screen.
const originalOS = Platform.OS;
Platform.OS = 'android';
const OnboardingScreen: React.FC = require('../OnboardingScreen').default;
afterAll(() => {
  Platform.OS = originalOS;
});

it.each(['android'] as const)(
  'places Skip below the top inset on %s',
  async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<OnboardingScreen />);
    });

    const skipText = tree!.root.find(
      n => typeof n.type === 'string' && n.props.children === 'Skip',
    );
    let button = skipText.parent;
    while (button && typeof button.props.onPress !== 'function') {
      button = button.parent;
    }
    const style = StyleSheet.flatten(button!.props.style);

    expect(style.position).toBe('absolute');
    expect(style.top).toBeGreaterThanOrEqual(INSETS.top);
  },
);
