/**
 * SubscriptionUpgradeScreen's getMultiGroupPricing callable (operation log)
 * and its purchase-funnel analytics events.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * screen moves to the modular API.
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

it('an admin of another group gets multi-group pricing, with an empty payload', async () => {
  mockUser = {uid: 'u1', adminGroups: ['g0']};
  seedCall('getMultiGroupPricing', {
    fullPriceUsd: 12,
    additionalPriceUsd: 6,
    existingActiveGroupCount: 1,
    isFirstGroup: false,
    recommendedPriceUsd: 6,
    additionalPriceId: 'price_add',
  });

  await render();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getMultiGroupPricing', data: {}},
  ]);
});

it('a first-time admin calls nothing', async () => {
  mockUser = {uid: 'u1', adminGroups: []};

  await render();

  expect(getOpLog()).toEqual([]);
});

it('logs the view and, on upgrade, the attempt at the displayed price', async () => {
  mockUser = {uid: 'u1', adminGroups: []};
  const tree = await render();

  await act(async () => {
    tree.root.findByProps({testID: 'upgrade-now-button'}).props.onPress();
  });

  expect((analytics.logEvent as jest.Mock).mock.calls).toEqual([
    ['subscription_view', {source: 'upgrade_screen'}],
    ['subscription_attempt', {price_usd: 12, billing_period: 'annual'}],
  ]);
});
