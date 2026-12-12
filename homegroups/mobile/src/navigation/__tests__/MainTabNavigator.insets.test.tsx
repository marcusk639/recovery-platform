/**
 * The tab bar and the limited-mode banner clear the Android system bars
 * (RN 0.88 upgrade, Task 10).
 *
 * Android is edge-to-edge from RN 0.88 (targetSdk 36), so the app draws under
 * the status and navigation bars. The tab bar's fixed Android height/padding
 * and the banner's fixed Android paddingTop left the tab labels under the
 * navigation bar and the banner under the status bar (API 36 emulator).
 */
import React from 'react';
import {Platform, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

let mockAuthenticated = false;
jest.mock('../../store/index', () => ({
  useAppDispatch: () => jest.fn(() => ({unwrap: () => Promise.resolve()})),
  useAppSelector: (selector: (s: object) => unknown) =>
    selector({
      auth: {
        isAuthenticated: mockAuthenticated,
        user: null,
        onboardingData: null,
      },
    }),
}));
jest.mock('../../store/slices/authSlice', () => ({
  selectOnboardingRoute: () => null,
  clearOnboardingRoute: () => ({type: 'auth/clearOnboardingRoute'}),
}));
jest.mock('../../store/slices/directMessagesSlice', () => ({
  fetchConversations: jest.fn(() => ({type: 'dm/fetch'})),
  selectTotalUnreadCount: () => 0,
}));
jest.mock('../../store/slices/chatSlice', () => ({
  fetchAllUnreadCounts: jest.fn(() => ({type: 'chat/fetchAll'})),
}));
jest.mock('../../store/slices/groupsSlice', () => ({
  selectMemberGroupIds: () => [],
}));
jest.mock('../GroupStackNavigator', () => () => null);
jest.mock('../ProfileNavigator', () => () => null);
jest.mock('../MessagesNavigator', () => () => null);
jest.mock('../../screens/meetings/MeetingFinderScreen', () => () => null);
jest.mock('../../screens/homegroup/GroupSearchScreen', () => () => null);
jest.mock('../../screens/admin/AdminPanelScreen', () => () => null);
jest.mock('../../components/onboarding', () => ({AuthModal: () => null}));
jest.mock('../../models/GroupModel', () => ({GroupModel: {}}));
jest.mock('../../models/UserModel', () => ({
  UserModel: {isSuperAdmin: jest.fn(() => Promise.resolve(false))},
}));

// The module object itself, so the spy reaches the navigator's import.
const safeArea = require('react-native-safe-area-context');
const INSETS = {top: 40, right: 0, bottom: 48, left: 0};

const originalOS = Platform.OS;
Platform.OS = 'android';
const MainTabNavigator: React.FC = require('../MainTabNavigator').default;
afterAll(() => {
  Platform.OS = originalOS;
});

beforeEach(() => {
  jest.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(INSETS);
});
afterEach(() => jest.restoreAllMocks());

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MainTabNavigator />);
  });
  return tree!;
};

it('pads the Android tab bar above the navigation bar', async () => {
  mockAuthenticated = true;
  const tree = await render();

  const navigator = tree.root.find(n => n.props.screenOptions !== undefined);
  const tabBar = StyleSheet.flatten(navigator.props.screenOptions.tabBarStyle);

  expect(tabBar.paddingBottom).toBeGreaterThanOrEqual(INSETS.bottom);
  expect(tabBar.height).toBeGreaterThanOrEqual(60 + INSETS.bottom);
});

it('pads the Android limited-mode banner below the status bar', async () => {
  mockAuthenticated = false;
  const tree = await render();

  const label = tree.root.find(
    n =>
      typeof n.type === 'string' &&
      n.props.children === 'Create an account to unlock all features',
  );
  let banner = label.parent;
  while (banner && typeof banner.props.onPress !== 'function') {
    banner = banner.parent;
  }

  expect(
    StyleSheet.flatten(banner!.props.style).paddingTop,
  ).toBeGreaterThanOrEqual(INSETS.top);
});
