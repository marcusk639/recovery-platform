/**
 * The card-donation flow's Stripe and Functions calls, pinned before
 * @stripe/stripe-react-native moves from 0.44 to 0.83 and before the screen's
 * functions().httpsCallable call moves to the modular API (RN 0.88 upgrade,
 * plan Tasks 2 and 7). The callable goes through the operation-log harness, so
 * this file must pass unchanged on both API shapes.
 */
import React from 'react';
import {EmitterSubscription, Linking} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'GroupDonation',
  }),
}));
jest.mock('react-redux', () => ({
  useSelector: (selector: (state: object) => unknown) => selector({}),
}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => jest.fn(),
}));
jest.mock('../../../store/slices/authSlice', () => ({
  selectUser: () => null,
  selectUserData: () => null,
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  completeDonation: jest.fn(() => ({type: 'groups/completeDonation'})),
  selectGroupById: () => ({
    id: 'g1',
    stripeConnectAccountId: 'acct_1',
    paymentLinks: {},
  }),
}));
jest.mock('../../../store/slices/treasurySlice', () => ({
  addExternalDonation: jest.fn(() => ({type: 'treasury/addExternal'})),
}));
jest.mock('@react-native-vector-icons/material-design-icons/static', () => 'Icon');

import {useStripe} from '@stripe/stripe-react-native';
import {
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import GroupDonationScreen from '../GroupDonationScreen';

const initPaymentSheet = jest.fn(() => Promise.resolve({error: null}));
const presentPaymentSheet = jest.fn(() => Promise.resolve({error: null}));

beforeEach(() => {
  jest.clearAllMocks();
  resetOpLog();
  (useStripe as jest.Mock).mockReturnValue({
    initPaymentSheet,
    presentPaymentSheet,
  });
  jest
    .spyOn(Linking, 'addEventListener')
    .mockReturnValue({remove: jest.fn()} as unknown as EmitterSubscription);
});

it('creates the PaymentIntent in cents and opens PaymentSheet with its client secret', async () => {
  seedCall('createStripePaymentIntent', {
    clientSecret: 'pi_1_secret_x',
    donationId: 'd1',
  });

  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupDonationScreen />);
  });
  await act(async () => {
    tree!.root.findByProps({testID: 'stripe-option-button'}).props.onPress();
  });
  await act(async () => {
    tree!.root
      .findByProps({testID: 'donation-amount-input'})
      .props.onChangeText('5');
  });
  await act(async () => {
    await tree!.root
      .findByProps({testID: 'stripe-payment-button'})
      .props.onPress();
  });

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'createStripePaymentIntent',
      data: {groupId: 'g1', amount: 500},
    },
  ]);
  expect(initPaymentSheet).toHaveBeenCalledWith(
    expect.objectContaining({
      merchantDisplayName: 'Homegroups',
      paymentIntentClientSecret: 'pi_1_secret_x',
      returnURL: 'homegroups-app://stripe-redirect',
      allowsDelayedPaymentMethods: false,
    }),
  );
  expect(presentPaymentSheet).toHaveBeenCalled();
});
