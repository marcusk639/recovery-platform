/**
 * Props for the app's NavigationContainer.
 *
 * `navigationInChildEnabled` keeps React Navigation 6's behaviour: an action a
 * navigator can't handle falls through to its child navigators. The app
 * relies on it (the Meetings tab opens MeetingDetail in the Home stack;
 * MainTabNavigator routes to tab screens through the root stack). v7
 * deprecates it; before React Navigation 8 those calls need explicit nested
 * targets (navigate('Home', {screen: ...})). Pinned by
 * src/navigation/__tests__/reactNavigation7.test.tsx.
 */
export const NAVIGATION_CONTAINER_PROPS = {
  navigationInChildEnabled: true,
} as const;
