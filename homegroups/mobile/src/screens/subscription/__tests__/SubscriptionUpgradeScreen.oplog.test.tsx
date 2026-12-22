/**
 * SubscriptionUpgradeScreen's getGroupSubscriptionPrice callable (operation
 * log) and its purchase-funnel analytics events.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money).
 * The screen shows the live group price for every admin since main's
 * live-price fix, which replaced the getMultiGroupPricing call.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/analytics', () =>
  require('../../../../__mocks__/firebase-modular/analytics'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'SubscriptionUpgrade',
  }),
}));
let mockUser: Record<string, unknown> | null = null;
jest.mock('../../../store', () => ({
  useAppSelector: () => mockUser,
}));
jest.mock('../../../store/slices/authSlice', () => ({selectUser: jest.fn()}));
jest.mock('../../../components/payments/SubscriptionWebView', () => () => null);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {instance as analytics} from '../../../../__mocks__/firebase-modular/analytics';
import {
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import SubscriptionUpgradeScreen from '../SubscriptionUpgradeScreen';

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<SubscriptionUpgradeScreen />);
  });
  return tree!;
};

beforeEach(() => {
  resetOpLog();
  jest.spyOn(analytics, 'logEvent');
});

afterEach(() => {
  jest.restoreAllMocks();
});

const ANNUAL_PRICE = {unitAmount: 2400, currency: 'usd', interval: 'year'};

it('an admin of another group loads the live price, with an empty payload', async () => {
  mockUser = {uid: 'u1', adminGroups: ['g0']};
  seedCall('getGroupSubscriptionPrice', ANNUAL_PRICE);

  await render();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getGroupSubscriptionPrice', data: {}},
  ]);
});

it('a first-time admin loads the same live price', async () => {
  mockUser = {uid: 'u1', adminGroups: []};
  seedCall('getGroupSubscriptionPrice', ANNUAL_PRICE);

  await render();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getGroupSubscriptionPrice', data: {}},
  ]);
});

it('logs the view and, on upgrade, the attempt at the displayed price', async () => {
  mockUser = {uid: 'u1', adminGroups: []};
  seedCall('getGroupSubscriptionPrice', ANNUAL_PRICE);
  const tree = await render();

  await act(async () => {
    tree.root.findByProps({testID: 'upgrade-now-button'}).props.onPress();
  });

  expect((analytics.logEvent as jest.Mock).mock.calls).toEqual([
    ['subscription_view', {source: 'upgrade_screen'}],
    ['subscription_attempt', {price_usd: 24, billing_period: 'annual'}],
  ]);
});
