import {Alert, Linking} from 'react-native';
import functions from '@react-native-firebase/functions';
import {
  act,
  byTestID,
  has,
  joinGroup,
  leaveGroup,
  mockChildProps,
  mockDispatch,
  mockGoBack,
  mockRequestAdminAccess,
  mockRouteParams,
  render,
  requestGroupAdminAccess,
  resetState,
  setUp,
} from './groupOverviewHarness';

// Characterization tests: pin the claim/payment, Stripe Connect, leave and
// admin-request flows before the screen is split.
setUp();

const press = (root: Parameters<typeof byTestID>[0], id: string) =>
  act(() => byTestID(root, id)[0].props.onPress());
const visible = (root: Parameters<typeof byTestID>[0], id: string) =>
  byTestID(root, id)[0].props.visible;
const alertButton = (call: number, text: string) =>
  (Alert.alert as jest.Mock).mock.calls[call][2].find(
    (b: {text: string}) => b.text === text,
  );

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('GroupOverviewScreen — claim and subscribe', () => {
  async function openClaimWithMessage(message: string) {
    resetState({group: {id: 'g1', admins: []}});
    const root = await render();
    press(root, 'group-overview-claim-button');
    act(() =>
      byTestID(root, 'group-claim-message-input')[0].props.onChangeText(
        message,
      ),
    );
    return root;
  }

  // The payment page is only reachable through the claim and value prop steps.
  async function reachPayment(message: string) {
    const root = await openClaimWithMessage(message);
    press(root, 'group-claim-submit-button');
    act(() => mockChildProps.AdminValuePropModal.onContinue());
    expect(mockChildProps.SubscriptionWebView.visible).toBe(true);
    return root;
  }

  it('blocks Continue until a message is entered', async () => {
    const root = await openClaimWithMessage('  ');
    expect(visible(root, 'group-claim-modal')).toBe(true);
    expect(byTestID(root, 'group-claim-submit-button')[0].props.disabled).toBe(
      true,
    );
  });

  it('walks claim -> value prop -> payment, passing the message along', async () => {
    const root = await openClaimWithMessage('I am the secretary');
    press(root, 'group-claim-submit-button');
    expect(visible(root, 'group-claim-modal')).toBe(false);
    expect(mockChildProps.AdminValuePropModal.visible).toBe(true);

    act(() => mockChildProps.AdminValuePropModal.onContinue());
    expect(mockChildProps.AdminValuePropModal.visible).toBe(false);
    expect(mockChildProps.SubscriptionWebView).toMatchObject({
      visible: true,
      groupId: 'g1',
      userId: 'user1',
      requestMessage: 'I am the secretary',
    });
  });

  it('returns to the claim modal when the value prop is closed', async () => {
    const root = await openClaimWithMessage('msg');
    press(root, 'group-claim-submit-button');
    act(() => mockChildProps.AdminValuePropModal.onClose());
    expect(visible(root, 'group-claim-modal')).toBe(true);
  });

  it('grants admin with the subscription id, then joins', async () => {
    const root = await reachPayment('msg');
    mockDispatch.mockClear();
    await act(async () => {
      await mockChildProps.SubscriptionWebView.onSuccess('sub_1');
    });
    expect(requestGroupAdminAccess).toHaveBeenCalledWith({
      groupId: 'g1',
      userId: 'user1',
      message: 'msg',
      subscriptionId: 'sub_1',
    });
    const types = mockDispatch.mock.calls.map(c => c[0].type);
    expect(types).toEqual(['groups/requestAdmin', 'groups/join']);
    expect(joinGroup).toHaveBeenCalledWith('g1');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Success!',
      'Your subscription is active and you have been added as an admin.',
    );
    expect(mockChildProps.SubscriptionWebView.visible).toBe(false);
    expect(visible(root, 'group-claim-modal')).toBe(false);
    // The draft message is cleared once admin access is granted.
    press(root, 'group-overview-claim-button');
    expect(byTestID(root, 'group-claim-message-input')[0].props.value).toBe('');
  });

  it('tells the user to contact support when the grant fails after payment', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await reachPayment('msg');
    mockDispatch.mockReturnValue({
      unwrap: () => Promise.reject(new Error('x')),
    });
    await act(async () => {
      await mockChildProps.SubscriptionWebView.onSuccess('sub_1');
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Payment was successful but we could not complete the admin request. Please contact support.',
    );
  });

  it('reports a payment error and reopens the claim modal on close', async () => {
    const root = await reachPayment('msg');
    act(() => mockChildProps.SubscriptionWebView.onError('Card declined'));
    expect(Alert.alert).toHaveBeenCalledWith('Payment Failed', 'Card declined');
    expect(mockChildProps.SubscriptionWebView.visible).toBe(false);
    act(() => mockChildProps.SubscriptionWebView.onClose());
    expect(visible(root, 'group-claim-modal')).toBe(true);
  });

  it('clears the message when the claim is cancelled', async () => {
    const root = await openClaimWithMessage('msg');
    press(root, 'group-claim-cancel-button');
    expect(visible(root, 'group-claim-modal')).toBe(false);
    press(root, 'group-overview-claim-button');
    expect(byTestID(root, 'group-claim-message-input')[0].props.value).toBe('');
  });

  it('opens the claim modal from the post-onboarding banner', async () => {
    resetState();
    mockRouteParams.showClaimBanner = true;
    const root = await render();
    press(root, 'claim-banner-action');
    expect(has(root, 'claim-banner-action')).toBe(false);
    expect(visible(root, 'group-claim-modal')).toBe(true);
  });
});

describe('GroupOverviewScreen — Stripe Connect setup', () => {
  const callable = jest.fn();
  beforeEach(() => {
    (functions().httpsCallable as jest.Mock).mockReturnValue(callable);
    resetState({
      group: {id: 'g1', admins: ['user1'], stripeConnectAccountId: 'a'},
    });
  });

  it('opens the onboarding link returned by createStripeAccountLink', async () => {
    callable.mockResolvedValue({data: {url: 'https://connect.example'}});
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const root = await render();
    press(root, 'group-admin-stripe-setup-button');
    await act(async () => press(root, 'stripe-setup-continue-button'));
    expect(functions().httpsCallable).toHaveBeenCalledWith(
      'createStripeAccountLink',
    );
    expect(callable).toHaveBeenCalledWith({
      groupId: 'g1',
      refreshUrl: 'homegroups-app://group-overview',
      returnUrl: 'homegroups-app://group-overview',
    });
    expect(open).toHaveBeenCalledWith('https://connect.example');
  });

  it('alerts when the server returns no link', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    callable.mockResolvedValue({data: {}});
    const root = await render();
    press(root, 'group-admin-stripe-setup-button');
    await act(async () => press(root, 'stripe-setup-continue-button'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to set up donations. Please try again later.',
    );
  });
});

describe('GroupOverviewScreen — leave and request admin', () => {
  it('leaves only after confirmation, then goes back', async () => {
    const root = await render();
    press(root, 'group-overview-leave-button');
    expect(leaveGroup).not.toHaveBeenCalled();
    await act(async () => alertButton(0, 'Leave').onPress());
    expect(leaveGroup).toHaveBeenCalledWith('g1');
    expect(mockGoBack).toHaveBeenCalled();
  });

  it.each([
    ['instant', 'Admin Access Granted!'],
    ['timed', 'Request Submitted'],
    [undefined, 'Request Submitted'],
  ])('reports the %s escalation outcome', async (level, title) => {
    mockRequestAdminAccess.mockResolvedValue({escalationLevel: level});
    const root = await render();
    press(root, 'group-overview-request-admin-link');
    await act(async () => alertButton(0, 'Request Access').onPress());
    expect(mockRequestAdminAccess).toHaveBeenCalledWith(
      'g1',
      'Requesting admin access to help manage this group.',
    );
    expect((Alert.alert as jest.Mock).mock.calls[1][0]).toBe(title);
  });
});
