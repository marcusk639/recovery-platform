/**
 * Money-path thunks against the normalized Firebase operation log:
 * groupsSlice.createGroup (createGroupWithSubscription),
 * groupsSlice.requestGroupAdminAccess (requestAdminAccessWithSubscription),
 * groupsSlice.completeDonation, and authSlice.updateFcmToken.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 1). This file
 * stays byte-identical until the modular Firebase migration is done (Task 7).
 * completeDonation's client-side treasury increment (readiness plan D-MP-15)
 * was pinned here until main's #425 moved the credit to the Stripe webhook;
 * its cases now pin that the thunk writes nothing.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  completeDonation,
  createGroup,
  requestGroupAdminAccess,
} from '../groupsSlice';
import {updateFcmToken} from '../authSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);
const SERVER_TS = {__fv: 'serverTimestamp'};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

describe('createGroup', () => {
  const args = {
    groupData: {name: 'Tuesday Night'},
    meetings: [{day: 'Tuesday', time: '19:00'}],
    paymentMethodId: 'pm_1',
  } as any;

  it('calls createGroupWithSubscription with the group, meetings and payment method', async () => {
    seedCall('createGroupWithSubscription', {success: true, group: {id: 'g1'}});

    const action = await run(createGroup(args));

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'createGroupWithSubscription',
        data: {
          groupData: {name: 'Tuesday Night'},
          meetings: [{day: 'Tuesday', time: '19:00'}],
          paymentMethodId: 'pm_1',
        },
      },
    ]);
    expect(action.type).toBe('groups/create/fulfilled');
    expect(action.payload).toEqual({id: 'g1'});
  });

  it('rejects when the callable reports no group', async () => {
    seedCall('createGroupWithSubscription', {success: false});

    const action = await run(createGroup(args));

    expect(action.type).toBe('groups/create/rejected');
    expect(action.payload).toBe('Failed to create group with subscription.');
  });

  it('rejects without calling anything when nobody is signed in', async () => {
    setCurrentUser(null);

    const action = await run(createGroup(args));

    expect(action.payload).toBe('No authenticated user');
    expect(getOpLog()).toEqual([]);
  });
});

describe('requestGroupAdminAccess', () => {
  it('calls requestAdminAccessWithSubscription with the claim fields', async () => {
    seedCall('requestAdminAccessWithSubscription', {
      success: true,
      group: {id: 'g1'},
    });

    const action = await run(
      requestGroupAdminAccess({
        groupId: 'g1',
        userId: 'u1',
        message: 'I chair Tuesdays',
        subscriptionId: 'sub_1',
      }),
    );

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'requestAdminAccessWithSubscription',
        data: {
          groupId: 'g1',
          message: 'I chair Tuesdays',
          subscriptionId: 'sub_1',
          userId: 'u1',
        },
      },
    ]);
    expect(action.payload).toEqual({id: 'g1'});
  });
});

describe('completeDonation', () => {
  it('writes nothing and resolves to the group read back (the webhook credits it)', async () => {
    seedDoc('groups/g1', {name: 'Tuesday Night', treasury: {balance: 10}});
    seedDoc('groups/g1/donations/d1', {status: 'pending', amount: 500});

    const action = await run(
      completeDonation({groupId: 'g1', amount: 5, donationId: 'd1'}),
    );

    expect(getOpLog()).toEqual([{op: 'get', path: 'groups/g1'}]);
    expect(action.type).toBe('groups/completeDonation/fulfilled');
    expect(action.payload).toMatchObject({id: 'g1', name: 'Tuesday Night'});
  });

  it('needs no donation record and still writes nothing', async () => {
    seedDoc('groups/g1', {name: 'Tuesday Night'});

    const action = await run(
      completeDonation({groupId: 'g1', amount: 5, donationId: 'nope'}),
    );

    expect(action.type).toBe('groups/completeDonation/fulfilled');
    expect(getOpLog()).toEqual([{op: 'get', path: 'groups/g1'}]);
  });
});

describe('updateFcmToken', () => {
  it('adds the device token to the user', async () => {
    seedDoc('users/u1', {fcmTokens: []});

    const action = await run(updateFcmToken({userId: 'u1', token: 'tok-1'}));

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: {
          fcmTokens: {__fv: 'arrayUnion', items: ['tok-1']},
          updatedAt: SERVER_TS,
        },
      },
    ]);
    expect(action.payload).toEqual({id: 'u1', fcmToken: 'tok-1'});
  });
});
