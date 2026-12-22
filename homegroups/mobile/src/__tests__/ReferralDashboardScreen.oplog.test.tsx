/**
 * ReferralDashboardScreen (referral credits) against the normalized Firebase
 * operation log, with the real referralSlice thunks.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: mount loads getReferralStats for anyone; only a group
 * admin (auth currentUser uid in group.admins) sees the dashboard and can call
 * generateReferralCode with the route's groupId; signed-out and non-admin
 * users get the refusal view and no generate call.
 */
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'ReferralDashboard',
  }),
}));
jest.mock('../store', () => {
  const redux = require('react-redux');
  return {useAppDispatch: redux.useDispatch, useAppSelector: redux.useSelector};
});
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (state: any, id: string) => state.groups[id],
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import React from 'react';
import {Alert, Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../__mocks__/firebase-modular/log';
import referralReducer from '../store/slices/referralSlice';
import ReferralDashboardScreen from '../screens/homegroup/ReferralDashboardScreen';

const {setCurrentUser} = require('../../__mocks__/firebase-modular/auth');

const NO_CODE = {
  code: null,
  totalReferrals: 0,
  conversions: 0,
  rewardsEarned: 0,
};

async function mount() {
  const store = configureStore({
    reducer: {
      referral: referralReducer,
      groups: (state = {g1: {id: 'g1', admins: ['admin1']}}) => state,
    },
  });
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <Provider store={store}>
        <ReferralDashboardScreen />
      </Provider>,
    );
  });
  return tree!;
}

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));

beforeEach(() => {
  resetOpLog();
  setCurrentUser(null);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('signed out: loads stats, shows the refusal view, offers no generate', async () => {
  seedCall('getReferralStats', NO_CODE);

  const tree = await mount();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getReferralStats', data: {}},
  ]);
  expect(texts(tree)).toContain(
    'Only group admins can access the Referral Program.',
  );
  expect(
    tree.root.findAllByProps({testID: 'generate-code-button'}),
  ).toHaveLength(0);
});

it('a member who is not an admin gets the refusal view', async () => {
  setCurrentUser({uid: 'member1'});
  seedCall('getReferralStats', NO_CODE);

  const tree = await mount();

  expect(texts(tree)).toContain(
    'Only group admins can access the Referral Program.',
  );
  expect(getOpLog().map(e => e.path)).toEqual(['getReferralStats']);
});

it('an admin generates a code for the route group', async () => {
  setCurrentUser({uid: 'admin1'});
  seedCall('getReferralStats', NO_CODE);
  seedCall('generateReferralCode', {code: 'HG-NEW1'});
  const tree = await mount();

  const button = tree.root.findByProps({testID: 'generate-code-button'});
  await act(async () => {
    await button.props.onPress();
  });

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getReferralStats', data: {}},
    {op: 'call', path: 'generateReferralCode', data: {groupId: 'g1'}},
  ]);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Success',
    'Your referral code has been generated!',
  );
});

it('a failed generate shows the fallback message (the payload has no .message)', async () => {
  setCurrentUser({uid: 'admin1'});
  seedCall('getReferralStats', NO_CODE);
  failNext('call', new Error('not-admin'), 'generateReferralCode');
  const tree = await mount();

  await act(async () => {
    await tree.root
      .findByProps({testID: 'generate-code-button'})
      .props.onPress();
  });

  expect(Alert.alert).toHaveBeenCalledWith(
    'Error',
    'Failed to generate referral code.',
  );
});

it('a failed stats load leaves the screen up with no further calls', async () => {
  setCurrentUser({uid: 'admin1'});
  failNext('call', new Error('internal'), 'getReferralStats');

  const tree = await mount();

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getReferralStats', data: {}},
  ]);
  expect(
    tree.root.findAllByProps({testID: 'generate-code-button'}).length,
  ).toBeGreaterThan(0);
});
