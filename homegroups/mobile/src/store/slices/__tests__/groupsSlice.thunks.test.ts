/**
 * groupsSlice characterization: what the Firestore-model thunks call, resolve
 * with, reject with and log (the callable thunks are in groupsSlice.callables). Pinned before the slice was split into modules;
 * must pass unchanged after.
 */
import {
  slice,
  makeStore,
  model,
  group,
  resetHarness,
  setCurrentUser,
  getOpLog,
  trackActivity,
  syncUserClaims,
  logger,
} from './groupsSliceHarness';

const NOW = 1_700_000_000_000;
const TTL = 5 * 60 * 1000;

beforeEach(() => {
  resetHarness();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('fetchUserGroups', () => {
  it('rejects when nobody is signed in', async () => {
    setCurrentUser(null);
    const action: any = await makeStore().dispatch(slice.fetchUserGroups());
    expect(action.payload).toBe('User not authenticated');
    expect(model('getUserGroups')).not.toHaveBeenCalled();
  });

  it('reads the signed-in user and resolves with their groups and uid', async () => {
    const groups = [group('g1', {admins: ['u1']}), group('g2')];
    model('getUserGroups').mockResolvedValue(groups);
    const store = makeStore();
    const action: any = await store.dispatch(slice.fetchUserGroups());
    expect(model('getUserGroups')).toHaveBeenCalledWith('u1');
    expect(action.payload).toEqual({groups, userId: 'u1'});
    expect(store.getState().groups.memberGroups).toEqual(['g1', 'g2']);
    expect(store.getState().groups.adminGroups).toEqual(['g1']);
    expect(store.getState().groups.lastFetched).toEqual({g1: NOW, g2: NOW});
  });

  it('rejects with the error message, or a fallback', async () => {
    model('getUserGroups').mockRejectedValueOnce(new Error('nope'));
    const store = makeStore();
    expect(
      ((await store.dispatch(slice.fetchUserGroups())) as any).payload,
    ).toBe('nope');
    model('getUserGroups').mockRejectedValueOnce({});
    expect(
      ((await store.dispatch(slice.fetchUserGroups())) as any).payload,
    ).toBe('Failed to fetch user groups');
  });

  it('skips while fresh and refetches once any member group is stale', async () => {
    model('getUserGroups').mockResolvedValue([group('g1')]);
    const store = makeStore();
    await store.dispatch(slice.fetchUserGroups());
    await store.dispatch(slice.fetchUserGroups());
    expect(model('getUserGroups')).toHaveBeenCalledTimes(1);

    (Date.now as jest.Mock).mockReturnValue(NOW + TTL + 1);
    await store.dispatch(slice.fetchUserGroups());
    expect(model('getUserGroups')).toHaveBeenCalledTimes(2);
  });

  it('skips while a groups request is loading', async () => {
    model('getUserGroups').mockReturnValue(new Promise(() => {}));
    const store = makeStore();
    store.dispatch(slice.fetchUserGroups());
    await store.dispatch(slice.fetchUserGroups());
    expect(model('getUserGroups')).toHaveBeenCalledTimes(1);
  });
});

describe('fetchGroupById', () => {
  it('rejects a missing group and an error, with fallbacks', async () => {
    const store = makeStore();
    model('getById').mockResolvedValueOnce(null);
    expect(
      ((await store.dispatch(slice.fetchGroupById('g1'))) as any).payload,
    ).toBe('Group not found');
    model('getById').mockRejectedValueOnce({});
    expect(
      ((await store.dispatch(slice.fetchGroupById('g1'))) as any).payload,
    ).toBe('Failed to fetch group');
  });

  it('skips a group fetched within the TTL', async () => {
    model('getById').mockResolvedValue(group('g1'));
    const store = makeStore();
    await store.dispatch(slice.fetchGroupById('g1'));
    await store.dispatch(slice.fetchGroupById('g1'));
    expect(model('getById')).toHaveBeenCalledTimes(1);
    (Date.now as jest.Mock).mockReturnValue(NOW + TTL + 1);
    await store.dispatch(slice.fetchGroupById('g1'));
    expect(model('getById')).toHaveBeenCalledTimes(2);
  });
});

describe('updateGroup and updateGroupPaymentLinks', () => {
  it('updateGroup writes through the model and records admin activity', async () => {
    model('update').mockResolvedValue(group('g1', {name: 'New'}));
    const action: any = await makeStore().dispatch(
      slice.updateGroup({groupId: 'g1', groupData: {name: 'New'}}),
    );
    expect(model('update')).toHaveBeenCalledWith('g1', {name: 'New'});
    expect(trackActivity).toHaveBeenCalledWith('u1', 'group_action', 'g1');
    expect(action.payload).toEqual(group('g1', {name: 'New'}));
  });

  it('updateGroupPaymentLinks writes only paymentLinks', async () => {
    const paymentLinks = {venmo: 'v'} as any;
    model('update').mockResolvedValue(group('g1'));
    await makeStore().dispatch(
      slice.updateGroupPaymentLinks({groupId: 'g1', paymentLinks}),
    );
    expect(model('update')).toHaveBeenCalledWith('g1', {paymentLinks});
    expect(trackActivity).toHaveBeenCalledWith('u1', 'group_action', 'g1');
  });

  it('records no activity when signed out, and rejects with fallbacks', async () => {
    setCurrentUser(null);
    model('update').mockResolvedValueOnce(group('g1'));
    const store = makeStore();
    await store.dispatch(slice.updateGroup({groupId: 'g1', groupData: {}}));
    expect(trackActivity).not.toHaveBeenCalled();

    model('update').mockRejectedValue({});
    const a: any = await store.dispatch(
      slice.updateGroup({groupId: 'g1', groupData: {}}),
    );
    const b: any = await store.dispatch(
      slice.updateGroupPaymentLinks({groupId: 'g1', paymentLinks: {} as any}),
    );
    expect([a.payload, b.payload]).toEqual([
      'Failed to update group',
      'Failed to update payment links',
    ]);
  });
});

describe('completeDonation', () => {
  it('only re-reads the group through the model', async () => {
    model('completeDonation').mockResolvedValue(group('g1'));
    const action: any = await makeStore().dispatch(
      slice.completeDonation({groupId: 'g1', amount: 5, donationId: 'd1'}),
    );
    expect(model('completeDonation')).toHaveBeenCalledWith('g1');
    expect(action.payload).toEqual(group('g1'));
    expect(getOpLog()).toEqual([]);
  });

  it('rejects with the message or a fallback', async () => {
    model('completeDonation').mockRejectedValue({});
    const action: any = await makeStore().dispatch(
      slice.completeDonation({groupId: 'g1', amount: 5, donationId: 'd1'}),
    );
    expect(action.payload).toBe('Failed to complete donation');
  });
});

describe.each([
  ['joinGroup', 'addMember', 'joining'],
  ['leaveGroup', 'removeMember', 'leaving'],
] as const)('%s', (thunk, method, verb) => {
  it('rejects when nobody is signed in', async () => {
    setCurrentUser(null);
    const action: any = await makeStore().dispatch(slice[thunk]('g1'));
    expect(action.payload).toBe('User not authenticated');
    expect(model(method)).not.toHaveBeenCalled();
  });

  it('changes membership, then syncs claims and logs it', async () => {
    model('getById').mockResolvedValue(group('g1'));
    const action: any = await makeStore().dispatch(slice[thunk]('g1'));
    expect(model(method)).toHaveBeenCalledWith('g1', 'u1');
    expect(syncUserClaims).toHaveBeenCalledTimes(1);
    expect(logger.debug).toHaveBeenCalledWith(
      `Claims synced after ${verb} group`,
    );
    expect(action.payload).toEqual(thunk === 'joinGroup' ? group('g1') : 'g1');
  });

  it('still succeeds when the claims sync fails, with a warning', async () => {
    const claimsError = new Error('claims');
    (syncUserClaims as jest.Mock).mockRejectedValue(claimsError);
    model('getById').mockResolvedValue(group('g1'));
    const action: any = await makeStore().dispatch(slice[thunk]('g1'));
    expect(action.type).toBe(`groups/${thunk}/fulfilled`);
    expect(logger.warn).toHaveBeenCalledWith(
      `Failed to sync claims after ${verb} group`,
      claimsError,
    );
  });

  it('rejects with the message or a fallback', async () => {
    model(method).mockRejectedValueOnce(new Error('denied'));
    const store = makeStore();
    expect(((await store.dispatch(slice[thunk]('g1'))) as any).payload).toBe(
      'denied',
    );
    model(method).mockRejectedValueOnce({});
    expect(((await store.dispatch(slice[thunk]('g1'))) as any).payload).toBe(
      thunk === 'joinGroup' ? 'Failed to join group' : 'Failed to leave group',
    );
    expect(syncUserClaims).not.toHaveBeenCalled();
  });
});
