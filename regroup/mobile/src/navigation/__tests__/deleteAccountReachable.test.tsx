/**
 * App Store 5.1.1(v): the Delete account links outside Personal must reach
 * the DeleteAccount root modal from where they are rendered. This renders the
 * real RootNavigator, so a link inside the auth stack (the landing screen) or
 * inside the gate (the paywall) is only green if the navigate() bubbles to a
 * navigator that registers DeleteAccount. Screens that would render are
 * stubbed; the links are the real components.
 */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { auth as mockAuth } from '../../../firebase-setup';
import { RootNavigator } from '../navigators';
import { Routes } from '../types';

// jest.setup.js stubs the navigators (every screen rendered at once) and
// useNavigation. This needs real routing: the real container and routers, in
// a navigator that renders only the focused screen (native-stack itself needs
// native react-native-screens).
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));
function mockMakeNavigator(router: 'StackRouter' | 'TabRouter') {
  const nav = jest.requireActual('@react-navigation/native');
  const Navigator = ({ id, initialRouteName, children, screenOptions, layout }: any) => {
    const { state, descriptors, NavigationContent } = nav.useNavigationBuilder(nav[router], {
      id,
      initialRouteName,
      children,
      screenOptions,
      layout,
    });
    return (
      <NavigationContent>{descriptors[state.routes[state.index].key].render()}</NavigationContent>
    );
  };
  return nav.createNavigatorFactory(Navigator);
}
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: mockMakeNavigator('StackRouter'),
}));
jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: mockMakeNavigator('TabRouter'),
  BottomTabBarHeightContext: require('react').createContext(undefined),
}));
jest.mock('../../state/store', () => ({
  useAppSelector: (select: (s: unknown) => unknown) =>
    select({ user: { user: { id: 'u1', houseId: 'house-1' } } }),
  useAppDispatch: () => jest.fn(),
}));
jest.mock('../../state/hooks', () => ({
  useAppSelector: (select: (s: unknown) => unknown) =>
    select({ user: { user: { id: 'u1', houseId: 'house-1' } } }),
  useAppDispatch: () => jest.fn(),
}));
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('../../components/rats-keyboard', () => ({
  RatsKeyboardScreenLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../../context/ModalContext', () => ({ ScreenModalHost: () => null }));
jest.mock('../../components/rats-logo/rats-logo', () => ({ RatsLogo: () => null }));
jest.mock('../../screens/Personal/DeleteAccount', () => {
  const { Text: T } = require('react-native');
  return () => <T testID="delete-account-screen">Delete account screen</T>;
});
// The landing screen with only the link under test.
jest.mock('../../screens/Landing/InitialLanding', () => {
  const LandingDeleteAccount = require('../../screens/Landing/LandingDeleteAccount').default;
  return () => <LandingDeleteAccount />;
});
// The gate as it blocks: the paywall (lapsed operator) or the limited view
// (resident of a blocked house).
let mockGateShows: 'paywall' | 'limited' = 'paywall';
jest.mock('../../components/subscription/SubscriptionGate', () => {
  const SubscriptionRequiredScreen =
    require('../../screens/Subscription/SubscriptionRequiredScreen').default;
  const ResidentLimitedView = require('../../components/subscription/ResidentLimitedView').default;
  return () =>
    mockGateShows === 'paywall' ? <SubscriptionRequiredScreen /> : <ResidentLimitedView />;
});
jest.mock('../../hooks/useSelectedHouse', () => ({
  useSelectedHouse: () => ({ house: { id: 'house-1' }, isLoading: false }),
}));
jest.mock('../../hooks/useSelectedGuest', () => ({
  useSelectedGuest: () => ({ guest: null, guestId: null, isLoading: false }),
}));

const auth = mockAuth as { currentUser: unknown };

function renderAt(initialRoute: Routes.PriorAuth | Routes.Main) {
  const ref = createNavigationContainerRef();
  const screen = render(
    <NavigationContainer ref={ref}>
      <RootNavigator initialRoute={initialRoute} />
    </NavigationContainer>,
  );
  return { ref, screen };
}

describe('DeleteAccount is reachable from the links outside Personal', () => {
  afterEach(() => {
    auth.currentUser = null;
  });

  it('from the landing screen (auth stack), for a signed-in account', async () => {
    auth.currentUser = { uid: 'u1', isAnonymous: false, email: 'someone@example.com' };
    const { ref, screen } = renderAt(Routes.PriorAuth);
    expect(ref.getCurrentRoute()?.name).toBe(Routes.InitialLanding);
    await act(async () => {
      fireEvent.press(screen.getByTestId('landing-delete-account'));
    });
    expect(ref.getCurrentRoute()?.name).toBe(Routes.DeleteAccount);
    expect(screen.getByTestId('delete-account-screen')).toBeTruthy();
  });

  it('from the paywall (inside the gate, in Main)', async () => {
    mockGateShows = 'paywall';
    const { ref, screen } = renderAt(Routes.Main);
    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-delete-account'));
    });
    expect(ref.getCurrentRoute()?.name).toBe(Routes.DeleteAccount);
    expect(screen.getByTestId('delete-account-screen')).toBeTruthy();
  });

  it('from the limited view (inside the gate, in Main)', async () => {
    mockGateShows = 'limited';
    const { ref, screen } = renderAt(Routes.Main);
    await act(async () => {
      fireEvent.press(screen.getByTestId('limited-delete-account'));
    });
    expect(ref.getCurrentRoute()?.name).toBe(Routes.DeleteAccount);
    expect(screen.getByTestId('delete-account-screen')).toBeTruthy();
  });
});
