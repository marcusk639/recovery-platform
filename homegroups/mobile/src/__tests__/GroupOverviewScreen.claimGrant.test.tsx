import {Alert} from 'react-native';
import {logger} from '../utils/logger';
import {
  act,
  byTestID,
  joinGroup,
  mockChildProps,
  reachPayment,
  refreshGroupById,
  requestGroupAdminAccess,
  routeDispatch,
  setUp,
} from './groupOverviewHarness';

// After payment the app confirms the grant (requestGroupAdminAccess) and joins
// the group. The web payment page has usually granted admin already, so a
// failure here must not tell a paid admin that the claim failed.
setUp();

const SUPPORT =
  'Payment was successful but we could not complete the admin request. Please contact support at admin@regroup-app.com.';
const SUCCESS =
  'Your subscription is active and you have been added as an admin.';

// The harness signs in 'user1'.
const groupWithAdmins = (admins: string[]) => () =>
  Promise.resolve({id: 'g1', admins});
const rejectWith =
  (code: string, message = 'refused') =>
  () =>
    Promise.reject({code, message});

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(logger, 'error').mockImplementation(() => {});
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
});

async function payAndSucceed(id = 'sub_1') {
  const root = await reachPayment('msg');
  await act(async () => {
    await mockChildProps.SubscriptionWebView.onSuccess(id);
  });
  return root;
}

describe('GroupOverviewScreen — grant after payment', () => {
  it('reports success when the confirming call fails but the user is already admin', async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith('functions/internal'),
      'groups/refresh': groupWithAdmins(['user1']),
    });
    await payAndSucceed();

    expect(refreshGroupById).toHaveBeenCalledWith('g1');
    // Joining adds the membership and refreshes the user's claims.
    expect(joinGroup).toHaveBeenCalledWith('g1');
    expect(Alert.alert).toHaveBeenCalledWith('Success!', SUCCESS);
    expect(Alert.alert).not.toHaveBeenCalledWith('Error', expect.anything());
  });

  it('reports success but logs an error when joining fails after the grant', async () => {
    routeDispatch({'groups/join': rejectWith('functions/unavailable')});
    await payAndSucceed();

    expect(refreshGroupById).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Success!', SUCCESS);
    expect(Alert.alert).not.toHaveBeenCalledWith('Error', expect.anything());
    expect(logger.error).toHaveBeenCalledWith(
      'Joining the group after an admin grant',
      expect.objectContaining({code: 'functions/unavailable'}),
    );
  });

  it('does not repeat "contact support" when the reason already says it', async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith(
        'functions/failed-precondition',
        'Please contact support to transfer this group.',
      ),
      'groups/refresh': groupWithAdmins(['other']),
    });
    await payAndSucceed();

    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Payment was successful but we could not complete the admin request: Please contact support to transfer this group. Email admin@regroup-app.com.',
    );
  });

  it("shows the server's reason when the claim is really refused", async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith(
        'functions/failed-precondition',
        'This group already has an admin.',
      ),
      'groups/refresh': groupWithAdmins(['other']),
    });
    await payAndSucceed();

    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Payment was successful but we could not complete the admin request: This group already has an admin. Please contact support at admin@regroup-app.com.',
    );
  });

  it('keeps the generic support message for an unexpected failure', async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith(
        'functions/internal',
        'Failed to request admin access with subscription.',
      ),
      'groups/refresh': groupWithAdmins(['other']),
    });
    await payAndSucceed();

    expect(Alert.alert).toHaveBeenCalledWith('Error', SUPPORT);
  });

  it('keeps the support message when the group cannot be re-read', async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith('functions/unavailable'),
      'groups/refresh': rejectWith('unavailable'),
    });
    await payAndSucceed();

    expect(Alert.alert).toHaveBeenCalledWith('Error', SUPPORT);
  });

  // Crashlytics groups reports by code, so the failure must keep it.
  it('logs the grant failure with its error code', async () => {
    routeDispatch({
      'groups/requestAdmin': rejectWith('functions/failed-precondition'),
      'groups/refresh': groupWithAdmins(['other']),
    });
    await payAndSucceed();

    expect(logger.error).toHaveBeenCalledWith(
      'Completing admin request after payment',
      expect.objectContaining({code: 'functions/failed-precondition'}),
    );
  });

  it('closes quietly when the page is closed after a successful grant', async () => {
    routeDispatch({});
    const root = await payAndSucceed();
    act(() => mockChildProps.SubscriptionWebView.onClose());

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledWith('Success!', SUCCESS);
    expect(byTestID(root, 'group-claim-modal')[0].props.visible).toBe(false);
    expect(requestGroupAdminAccess).toHaveBeenCalledTimes(1);
  });
});
