/**
 * A tap is never decided against a half-loaded account. Splash delivers a tap
 * only to a signed-in (non-anonymous) user and holds it otherwise
 * (deliverAppLink); every action that makes a signed-in user (login,
 * autoLogin, the setup retry) sets the user doc and the ID token in the same
 * reducer step, so the tap reads the account's subscription and claims from
 * the same moment. These cases run the real user slice.
 */
jest.mock('../../users', () => ({}));
jest.mock('../../../navigation/improved-navigation-service', () => ({
  __esModule: true,
  default: { navigateToInvitation: jest.fn() },
}));

import { configureStore } from '@reduxjs/toolkit';
import userReducer, { anonymouslyLogin, autoLogin, login } from '../../../state/slices/userSlice';
import {
  deliverAppLink,
  deliverPendingAppLink,
  isSignedInUser,
} from '../../appLinks/deliverAppLink';
import { tapAction } from '../notificationTap';

const makeStore = () => configureStore({ reducer: { user: userReducer } });

const operatorDoc = {
  id: 'u1',
  isSuperAdmin: true,
  isAnonymous: false,
  subscriptionMetadata: { subscriptionId: 'sub_1' },
};
const operatorToken = { claims: { superAdmin: { hA: true, hB: true }, admin: {}, guest: {} } };

describe('a tap and the account it is decided for', () => {
  it('is held, not decided, while no user has loaded', () => {
    const store = makeStore();
    const onNotificationTap = jest.fn();
    expect(isSignedInUser(store.getState().user.user)).toBe(false);

    deliverAppLink(
      { kind: 'notification', screen: 'webBilling' },
      {
        signedIn: isSignedInUser(store.getState().user.user),
        dispatch: store.dispatch,
        onNotificationTap,
      },
    );

    expect(onNotificationTap).not.toHaveBeenCalled();
    expect(store.getState().user.pendingAppLink).toEqual({
      kind: 'notification',
      screen: 'webBilling',
    });
  });

  it('is held while the user is anonymous (signed out), whose doc has no subscription or claims', () => {
    const store = makeStore();
    store.dispatch(
      anonymouslyLogin.fulfilled({ user: { id: 'anon', isAnonymous: true } as never }, 'r0'),
    );
    expect(isSignedInUser(store.getState().user.user)).toBe(false);
  });

  it.each([
    ['autoLogin', autoLogin.fulfilled],
    ['login', login.fulfilled],
  ])('%s sets the user doc and the token in one step', (_name, fulfilled) => {
    const store = makeStore();
    store.dispatch(
      (fulfilled as typeof autoLogin.fulfilled)(
        { user: operatorDoc as never, token: operatorToken as never, setupRecoveryFailed: false },
        'r1',
        {} as never,
      ),
    );
    const { user, token } = store.getState().user;

    expect(isSignedInUser(user)).toBe(true);
    expect(token).toEqual(operatorToken);
    expect(tapAction({ screen: 'webBilling' }, user, token.claims)).toEqual({ kind: 'webBilling' });
    expect(tapAction({ screen: 'paymentDashboard', houseId: 'hB' }, user, token.claims)).toEqual({
      kind: 'route',
      route: expect.any(String),
      houseId: 'hB',
    });
  });

  it('delivers a tap held before sign-in with its house, for the account that signed in', () => {
    const store = makeStore();
    const onNotificationTap = jest.fn();
    deliverAppLink(
      { kind: 'notification', screen: 'paymentDashboard', houseId: 'hB' },
      { signedIn: false, dispatch: store.dispatch, onNotificationTap },
    );
    store.dispatch(
      autoLogin.fulfilled(
        { user: operatorDoc as never, token: operatorToken as never, setupRecoveryFailed: false },
        'r2',
        {} as never,
      ),
    );
    const { pendingAppLink, pendingAppLinkReceivedAt } = store.getState().user;

    expect(
      deliverPendingAppLink(
        { pendingAppLink, pendingAppLinkReceivedAt },
        {
          signedIn: isSignedInUser(store.getState().user.user),
          dispatch: store.dispatch,
          onNotificationTap,
        },
      ),
    ).toBe(true);
    expect(onNotificationTap).toHaveBeenCalledWith({ screen: 'paymentDashboard', houseId: 'hB' });
  });
});
