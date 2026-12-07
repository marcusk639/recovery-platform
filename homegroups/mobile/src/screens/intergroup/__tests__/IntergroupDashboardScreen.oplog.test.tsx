/**
 * IntergroupDashboardScreen's upgradeIntergroupTier callable against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * screen moves to the modular API.
 */
import React from 'react';
import {Alert, Linking} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {intergroupId: 'ig1'},
    name: 'IntergroupDashboard',
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => () => ({unwrap: () => Promise.resolve()}),
}));
jest.mock('../../../store/slices/intergroupSlice', () => ({
  loadIntergroup: jest.fn(() => ({type: 'intergroup/load'})),
  loadAffiliatedGroups: jest.fn(() => ({type: 'intergroup/loadAffiliated'})),
  selectIntergroup: () => ({
    id: 'ig1',
    name: 'Area 1',
    tier: 'tier_a',
    maxGroups: 10,
    subscriptionStatus: 'active',
  }),
  selectAffiliatedGroups: () => [],
  selectIntergroupGroupCount: () => 0,
  selectIsAtGroupLimit: () => false,
}));

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import IntergroupDashboardScreen from '../IntergroupDashboardScreen';

const pressUpgrade = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<IntergroupDashboardScreen />);
  });
  const label = tree!.root.find(
    n =>
      (n.type as unknown) === 'Text' &&
      n.props.children === 'Upgrade to Unlimited',
  );
  let node = label.parent;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  await act(async () => {
    await node!.props.onPress();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  resetOpLog();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('asks for an upgrade checkout for the intergroup and opens it', async () => {
  seedCall('upgradeIntergroupTier', {checkoutUrl: 'https://checkout.test/s1'});

  await pressUpgrade();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'upgradeIntergroupTier', data: {intergroupId: 'ig1'}},
  ]);
  expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.test/s1');
});

it('reports a failed upgrade and opens nothing', async () => {
  failNext('call', new Error('No price'), 'upgradeIntergroupTier');

  await pressUpgrade();

  expect(Alert.alert).toHaveBeenCalledWith('Upgrade Failed', 'No price');
  expect(Linking.openURL).not.toHaveBeenCalled();
});
