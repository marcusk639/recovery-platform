import {Alert, DevSettings} from 'react-native';
import {
  groupParamsFromRoute,
  openSponsorshipAnalytics,
  registerDevMenuItems,
  SPONSORSHIP_ANALYTICS_MENU_TITLE,
} from '../devMenu';

const makeNavigation = (params: object | undefined, ready = true) => ({
  isReady: jest.fn(() => ready),
  getCurrentRoute: jest.fn(() => ({key: 'k', name: 'GroupOverview', params})),
  navigate: jest.fn(),
});

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('groupParamsFromRoute', () => {
  it('returns the group id and name from route params', () => {
    expect(groupParamsFromRoute({groupId: 'g1', groupName: 'Hope'})).toEqual({
      groupId: 'g1',
      groupName: 'Hope',
    });
  });

  it('falls back to "Group" when the name is missing or blank', () => {
    expect(groupParamsFromRoute({groupId: 'g1'})).toEqual({
      groupId: 'g1',
      groupName: 'Group',
    });
    expect(groupParamsFromRoute({groupId: 'g1', groupName: ''})).toEqual({
      groupId: 'g1',
      groupName: 'Group',
    });
  });

  it.each([
    ['undefined params', undefined],
    ['no groupId', {groupName: 'Hope'}],
    ['blank groupId', {groupId: ''}],
    ['non-string groupId', {groupId: 42}],
  ])('returns null for %s', (_label, params) => {
    expect(groupParamsFromRoute(params)).toBeNull();
  });
});

describe('openSponsorshipAnalytics', () => {
  it('opens the analytics screen in the Home stack for the current group', () => {
    const navigation = makeNavigation({groupId: 'g1', groupName: 'Hope'});

    openSponsorshipAnalytics(navigation);

    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledWith('Main', {
      screen: 'Home',
      params: {
        screen: 'SponsorshipAnalytics',
        params: {groupId: 'g1', groupName: 'Hope'},
      },
    });
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('alerts and does not navigate when the current screen has no group', () => {
    const navigation = makeNavigation({});

    openSponsorshipAnalytics(navigation);

    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      'Sponsorship Analytics',
      'Open a group first, then choose this item again.',
    );
  });

  it('alerts when navigation is not ready or missing', () => {
    const notReady = makeNavigation({groupId: 'g1'}, false);

    openSponsorshipAnalytics(notReady);
    openSponsorshipAnalytics(null);

    expect(notReady.getCurrentRoute).not.toHaveBeenCalled();
    expect(notReady.navigate).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledTimes(2);
  });
});

describe('registerDevMenuItems', () => {
  it('adds one dev menu item that reads navigation when pressed', () => {
    const addMenuItem = jest
      .spyOn(DevSettings, 'addMenuItem')
      .mockImplementation(() => {});
    const navigation = makeNavigation({groupId: 'g1', groupName: 'Hope'});
    const getNavigation = jest.fn(() => navigation);

    registerDevMenuItems(getNavigation);

    expect(addMenuItem).toHaveBeenCalledTimes(1);
    expect(addMenuItem.mock.calls[0][0]).toBe(SPONSORSHIP_ANALYTICS_MENU_TITLE);
    expect(getNavigation).not.toHaveBeenCalled();

    const handler = addMenuItem.mock.calls[0][1];
    handler();

    expect(getNavigation).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });
});
