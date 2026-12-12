import {Alert, DevSettings} from 'react-native';

export const SPONSORSHIP_ANALYTICS_MENU_TITLE = 'Open Sponsorship Analytics';

type GroupParams = {groupId: string; groupName: string};

type DevMenuNavigation = {
  isReady(): boolean;
  getCurrentRoute(): {params?: object} | undefined;
  navigate(name: 'Main', params: object): void;
};

export function groupParamsFromRoute(params: unknown): GroupParams | null {
  if (typeof params !== 'object' || params === null) {
    return null;
  }
  const {groupId, groupName} = params as {
    groupId?: unknown;
    groupName?: unknown;
  };
  if (typeof groupId !== 'string' || groupId === '') {
    return null;
  }
  return {
    groupId,
    groupName:
      typeof groupName === 'string' && groupName !== '' ? groupName : 'Group',
  };
}

export function openSponsorshipAnalytics(
  navigation: DevMenuNavigation | null,
): void {
  const group =
    navigation && navigation.isReady()
      ? groupParamsFromRoute(navigation.getCurrentRoute()?.params)
      : null;
  if (!navigation || !group) {
    Alert.alert(
      'Sponsorship Analytics',
      'Open a group first, then choose this item again.',
    );
    return;
  }
  navigation.navigate('Main', {
    screen: 'Home',
    params: {screen: 'SponsorshipAnalytics', params: group},
  });
}

// Nothing in the app navigates to SponsorshipAnalytics yet, so device checks
// reach it from the React Native dev menu. DevSettings is a no-op in release
// builds and replaces an item with the same title on Fast Refresh.
export function registerDevMenuItems(
  getNavigation: () => DevMenuNavigation | null,
): void {
  DevSettings.addMenuItem(SPONSORSHIP_ANALYTICS_MENU_TITLE, () =>
    openSponsorshipAnalytics(getNavigation()),
  );
}
