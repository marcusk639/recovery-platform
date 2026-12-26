/**
 * groupsSlice characterization: the callable thunks (createGroup and
 * requestGroupAdminAccess) — what they send, reject with and log. The
 * callables stay in the slice; pinned before the slice was split into
 * modules and must pass unchanged after.
 */
import {
  slice,
  makeStore,
  group,
  resetHarness,
  setCurrentUser,
  seedCall,
  failNext,
  getOpLog,
  logger,
} from './groupsSliceHarness';

beforeEach(() => {
  resetHarness();
});

describe('createGroup', () => {
  const args = {groupData: {name: 'G'}, meetings: [], paymentMethodId: 'pm'};

  it('rejects when nobody is signed in, without calling the server', async () => {
    setCurrentUser(null);
    const action: any = await makeStore().dispatch(slice.createGroup(args));
    expect(action.payload).toBe('No authenticated user');
    expect(action.meta.code).toBeUndefined();
    expect(getOpLog()).toEqual([]);
  });

  it('rejects an unsuccessful response with the generic message', async () => {
    seedCall('createGroupWithSubscription', {success: false});
    const action: any = await makeStore().dispatch(slice.createGroup(args));
    expect(action.payload).toBe('Failed to create group with subscription.');
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'createGroupWithSubscription', data: args},
    ]);
  });

  it('logs a thrown error and keeps its code on meta', async () => {
    const error = {code: 'functions/internal', message: 'down'};
    failNext('call', error, 'createGroupWithSubscription');
    const action: any = await makeStore().dispatch(slice.createGroup(args));
    expect(logger.error).toHaveBeenCalledWith(
      'Error creating group with subscription',
      error,
    );
    expect(action.payload).toBe('down');
    expect(action.meta.code).toBe('functions/internal');
  });
});

describe('requestGroupAdminAccess', () => {
  const args = {
    groupId: 'g1',
    userId: 'u1',
    message: 'hi',
    paymentMethodId: 'pm',
  };

  it('sends every field and resolves with the granted group', async () => {
    seedCall('requestAdminAccessWithSubscription', {
      success: true,
      group: group('g1', {admins: ['u1']}),
    });
    const action: any = await makeStore().dispatch(
      slice.requestGroupAdminAccess(args),
    );
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'requestAdminAccessWithSubscription',
        data: {
          groupId: 'g1',
          message: 'hi',
          paymentMethodId: 'pm',
          subscriptionId: undefined,
          userId: 'u1',
        },
      },
    ]);
    expect(action.payload).toEqual(group('g1', {admins: ['u1']}));
  });

  it('rejects an unsuccessful response with no code', async () => {
    seedCall('requestAdminAccessWithSubscription', {success: true});
    const action: any = await makeStore().dispatch(
      slice.requestGroupAdminAccess(args),
    );
    expect(action.payload).toEqual({
      code: undefined,
      message: 'Failed to request admin access with subscription.',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a thrown error', async () => {
    const error = {code: 42, message: 'x'};
    failNext('call', error, 'requestAdminAccessWithSubscription');
    const action: any = await makeStore().dispatch(
      slice.requestGroupAdminAccess(args),
    );
    expect(logger.error).toHaveBeenCalledWith(
      'Error requesting admin access with subscription',
      error,
    );
    expect(action.payload).toEqual({code: undefined, message: 'x'});
  });
});
