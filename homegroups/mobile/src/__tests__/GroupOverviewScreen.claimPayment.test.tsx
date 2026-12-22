import {Alert} from 'react-native';
import functions from '@react-native-firebase/functions';
import {
  act,
  byTestID,
  mockChildProps,
  mockDispatch,
  openClaimWithMessage,
  press,
  reachPayment,
  render,
  requestGroupAdminAccess,
  resetState,
  routeDispatch,
  setUp,
  stubCallables,
  texts,
} from './groupOverviewHarness';

// The claim modal shows the price checkout will charge, and a payment page
// that reports success twice (or without an id) grants admin at most once.
setUp();

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

const annual = {unitAmount: 2400, currency: 'usd', interval: 'year'};
const subscriptionText = (root: Parameters<typeof texts>[0]) =>
  texts(root).find(t => t.startsWith('An annual subscription')) ?? '';

describe('GroupOverviewScreen — live subscription price', () => {
  it('shows the live annual price in the claim modal', async () => {
    stubCallables({
      getGroupSubscriptionPrice: () => Promise.resolve({data: annual}),
    });
    const root = await openClaimWithMessage('msg');
    expect(subscriptionText(root)).toBe(
      "An annual subscription ($24/year) is required to manage this group. You'll be taken to a secure payment page next.",
    );
  });

  it('does not fetch the price until the claim modal opens', async () => {
    resetState({group: {id: 'g1', admins: []}});
    await render();
    expect(functions().httpsCallable).not.toHaveBeenCalledWith(
      'getGroupSubscriptionPrice',
    );
  });

  it('shows no amount at all when the price cannot be loaded', async () => {
    stubCallables({
      getGroupSubscriptionPrice: () => Promise.reject(new Error('offline')),
    });
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const root = await openClaimWithMessage('msg');
    const text = subscriptionText(root);
    expect(text).toBe(
      "An annual subscription is required to manage this group. You'll see the price on the secure payment page next.",
    );
    expect(text).not.toContain('$');
  });
});

describe('GroupOverviewScreen — payment success callbacks', () => {
  const succeed = (id: string) =>
    mockChildProps.SubscriptionWebView.onSuccess(id);

  it('grants admin once when the payment page reports success twice', async () => {
    // A second grant would fail, so granting twice shows an error alert.
    routeDispatch({
      'groups/requestAdmin': call =>
        call === 1
          ? Promise.resolve()
          : Promise.reject({code: 'functions/already-exists', message: 'x'}),
      // Not admin per a re-read, so a second grant ends in an error alert.
      'groups/refresh': () => Promise.resolve({id: 'g1', admins: ['other']}),
    });
    await reachPayment('msg');
    await act(async () => {
      await Promise.all([succeed('sub_1'), succeed('sub_1')]);
    });
    expect(requestGroupAdminAccess).toHaveBeenCalledTimes(1);
    expect(Alert.alert).not.toHaveBeenCalledWith('Error', expect.anything());
  });

  it('ignores a success callback that arrives after admin was granted', async () => {
    await reachPayment('msg');
    await act(async () => {
      await succeed('sub_1');
    });
    await act(async () => {
      await succeed('sub_1');
    });
    expect(requestGroupAdminAccess).toHaveBeenCalledTimes(1);
  });

  const SUPPORT =
    'Payment was successful but we could not complete the admin request. Please contact support at admin@regroup-app.com.';

  it('keeps the payment page open after a success callback without an id', async () => {
    await reachPayment('msg');
    await act(async () => {
      await succeed('');
    });
    expect(requestGroupAdminAccess).not.toHaveBeenCalled();
    expect(mockChildProps.SubscriptionWebView.visible).toBe(true);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  // The success URL can arrive without an id before the page's message
  // carries the real one; the paid user must still become admin.
  it('still grants admin when an id-less success precedes the real one', async () => {
    await reachPayment('msg');
    await act(async () => {
      await succeed('');
    });
    await act(async () => {
      await succeed('sub_1');
    });
    expect(requestGroupAdminAccess).toHaveBeenCalledTimes(1);
    expect(requestGroupAdminAccess).toHaveBeenCalledWith(
      expect.objectContaining({subscriptionId: 'sub_1'}),
    );
    expect(Alert.alert).not.toHaveBeenCalledWith('Error', SUPPORT);
  });

  it('tells a paid user to contact support if the page closes with no id', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const root = await reachPayment('msg');
    await act(async () => {
      await succeed('');
    });
    act(() => mockChildProps.SubscriptionWebView.onClose());
    expect(Alert.alert).toHaveBeenCalledWith('Error', SUPPORT);
    expect(mockChildProps.SubscriptionWebView.visible).toBe(false);
    // Paid already: do not send them back into the claim flow to pay again.
    expect(byTestID(root, 'group-claim-modal')[0].props.visible).toBe(false);
  });

  // A page error after success (e.g. a failed sub-resource load) must not
  // close the page before the real id arrives.
  it('ignores a page error once success has been reported', async () => {
    await reachPayment('msg');
    await act(async () => {
      await succeed('');
    });
    act(() => mockChildProps.SubscriptionWebView.onError('HTTP 404'));
    expect(mockChildProps.SubscriptionWebView.visible).toBe(true);
    expect(Alert.alert).not.toHaveBeenCalledWith('Payment Failed', 'HTTP 404');
    await act(async () => {
      await succeed('sub_1');
    });
    expect(requestGroupAdminAccess).toHaveBeenCalledWith(
      expect.objectContaining({subscriptionId: 'sub_1'}),
    );
  });

  it('accepts the success of a new payment after a failed grant', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const root = await reachPayment('msg');
    mockDispatch.mockReturnValueOnce({
      unwrap: () => Promise.reject(new Error('x')),
    });
    await act(async () => {
      await succeed('sub_1');
    });
    press(root, 'group-overview-claim-button');
    press(root, 'group-claim-submit-button');
    act(() => mockChildProps.AdminValuePropModal.onContinue());
    await act(async () => {
      await succeed('sub_2');
    });
    expect(requestGroupAdminAccess).toHaveBeenLastCalledWith(
      expect.objectContaining({subscriptionId: 'sub_2'}),
    );
    expect(byTestID(root, 'group-claim-modal')[0].props.visible).toBe(false);
  });
});
