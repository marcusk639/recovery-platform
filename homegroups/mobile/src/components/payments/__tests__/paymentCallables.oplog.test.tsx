/**
 * The payment components' callables against the normalized Firebase
 * operation log: SubscriptionWebView → createWebAuthToken and
 * AskAdminUpgradeModal → notifyAdminUpgradeRequest.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * components move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import AskAdminUpgradeModal from '../AskAdminUpgradeModal';
import SubscriptionWebView from '../SubscriptionWebView';

beforeEach(() => {
  resetOpLog();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('SubscriptionWebView', () => {
  const props = {
    onClose: jest.fn(),
    onSuccess: jest.fn(),
    onError: jest.fn(),
    userId: 'u1',
    userEmail: 'member@example.test',
    userName: 'Member',
    groupId: 'g1',
    groupName: 'Tuesday Night',
  };

  it('asks for a web auth token, with no payload, when it opens', async () => {
    seedCall('createWebAuthToken', {token: 'tok_1'});

    await act(async () => {
      renderer.create(<SubscriptionWebView visible {...props} />);
    });

    expect(getOpLog()).toEqual([{op: 'call', path: 'createWebAuthToken'}]);
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('calls nothing while hidden', async () => {
    await act(async () => {
      renderer.create(<SubscriptionWebView visible={false} {...props} />);
    });

    expect(getOpLog()).toEqual([]);
  });

  it('reports a failed token call', async () => {
    failNext('call', new Error('unauthenticated'), 'createWebAuthToken');

    await act(async () => {
      renderer.create(<SubscriptionWebView visible {...props} />);
    });

    expect(props.onError).toHaveBeenCalledWith(
      'Failed to authenticate. Please try again.',
    );
  });
});

describe('AskAdminUpgradeModal', () => {
  const render = async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <AskAdminUpgradeModal
          visible
          onClose={jest.fn()}
          groupId="g1"
          featureName="Treasury reports"
        />,
      );
    });
    await act(async () => {
      await tree!.root
        .findByProps({testID: 'ask-admin-upgrade-button'})
        .props.onPress();
    });
  };

  it('notifies the admin with the group and the feature', async () => {
    await render();

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'notifyAdminUpgradeRequest',
        data: {groupId: 'g1', featureName: 'Treasury reports'},
      },
    ]);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Request Sent',
      'Your group admin has been notified about your request.',
    );
  });

  it('explains the 24-hour limit when the callable is rate-limited', async () => {
    failNext(
      'call',
      Object.assign(new Error('limit'), {code: 'resource-exhausted'}),
      'notifyAdminUpgradeRequest',
    );

    await render();

    expect(Alert.alert).toHaveBeenCalledWith(
      'Already Requested',
      expect.stringContaining('last 24 hours'),
    );
  });
});
