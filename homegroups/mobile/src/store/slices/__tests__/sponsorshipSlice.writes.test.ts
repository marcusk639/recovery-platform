/**
 * Characterization of sponsorshipSlice's plain write thunks at the Firestore
 * boundary: the paths written, the exact document shapes (server-timestamp
 * sentinels included), the payloads, state transitions and rejections.
 * Oddities are pinned as they are, with a comment.
 */
import {
  SERVER_TIMESTAMP,
  buildStore,
  createNewSponsorship,
  docSnapshot,
  failOn,
  fakeTimestamp,
  fetchGroupSponsorships,
  firestoreCalls,
  querySnapshot,
  resetSponsorshipHarness,
  respondTo,
  signOut,
  updateSponsorAvailability,
  updateSponsorshipStatus,
} from './sponsorshipHarness';

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
});

describe('createNewSponsorship', () => {
  const arg = {
    groupId: 'group-1',
    sponsorId: 'sponsor-1',
    sponseeId: 'sponsee-1',
  };

  // ODDITY: the document has no sponsorName/sponseeName, unlike the one
  // acceptSponsorshipRequest writes.
  it('adds an active sponsorship with server timestamps and returns the new id', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(createNewSponsorship(arg));
    expect(firestoreCalls()).toEqual([
      {
        op: 'add',
        path: 'sponsorships',
        data: {
          ...arg,
          status: 'active',
          startDate: SERVER_TIMESTAMP,
          createdAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ]);
    expect(result.payload).toBe('added-id');
    expect(store.getState().sponsorship.sponsorships.ids).toEqual([]);
  });

  // ODDITY: there is no pending case, so loading never goes true.
  it('leaves loading false while in flight', () => {
    const store = buildStore();
    const pending = store.dispatch(createNewSponsorship(arg));
    expect(store.getState().sponsorship.loading).toBe(false);
    return pending;
  });

  it('rejects with the error message, or the fallback for a non-Error', async () => {
    failOn('add', 'sponsorships', new Error('write denied'));
    const store = buildStore();
    const result: any = await store.dispatch(createNewSponsorship(arg));
    expect(result.payload).toBe('write denied');
    expect(store.getState().sponsorship.error).toBe('write denied');

    failOn('add', 'sponsorships', null);
    const again: any = await store.dispatch(createNewSponsorship(arg));
    expect(again.payload).toBe('Failed to create sponsorship');
  });
});

describe('updateSponsorshipStatus', () => {
  async function storeWithSponsorship() {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        {
          id: 's-1',
          data: {
            status: 'active',
            startDate: fakeTimestamp('2026-01-01T00:00:00Z'),
            endDate: null,
            createdAt: fakeTimestamp('2026-01-01T00:00:00Z'),
            updatedAt: fakeTimestamp('2026-01-01T00:00:00Z'),
          },
        },
      ]),
    );
    const store = buildStore();
    await store.dispatch(fetchGroupSponsorships('group-1'));
    firestoreCalls().length = 0;
    return store;
  }

  it('sets status, a server endDate and updatedAt when ending', async () => {
    const store = await storeWithSponsorship();
    const result: any = await store.dispatch(
      updateSponsorshipStatus({
        groupId: 'g',
        sponsorshipId: 's-1',
        status: 'completed',
      }),
    );
    expect(firestoreCalls()).toEqual([
      {
        op: 'update',
        path: 'sponsorships/s-1',
        data: {
          status: 'completed',
          endDate: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ]);
    expect(result.payload).toEqual({sponsorshipId: 's-1', status: 'completed'});
    const entity = store.getState().sponsorship.sponsorships.entities['s-1'];
    expect(entity?.status).toBe('ended');
    expect(entity?.endDate).toEqual(expect.any(String));
  });

  // ODDITY: reactivating writes endDate: null to Firestore, but the reducer
  // leaves the entity's endDate as it was.
  it('writes endDate null when reactivating', async () => {
    const store = await storeWithSponsorship();
    await store.dispatch(
      updateSponsorshipStatus({
        groupId: 'g',
        sponsorshipId: 's-1',
        status: 'active',
      }),
    );
    expect(firestoreCalls()[0].data).toEqual({
      status: 'active',
      endDate: null,
      updatedAt: SERVER_TIMESTAMP,
    });
    expect(
      store.getState().sponsorship.sponsorships.entities['s-1']?.status,
    ).toBe('active');
  });

  it('writes even when the sponsorship is not in state, leaving state alone', async () => {
    const store = buildStore();
    await store.dispatch(
      updateSponsorshipStatus({
        groupId: 'g',
        sponsorshipId: 'missing',
        status: 'terminated',
      }),
    );
    expect(firestoreCalls()).toHaveLength(1);
    expect(store.getState().sponsorship.sponsorships.ids).toEqual([]);
  });

  // ODDITY: no try/catch and no rejected reducer.
  it('rejects via action.error without touching state', async () => {
    failOn('update', 'sponsorships/s-1', new Error('update denied'));
    const store = buildStore();
    const result: any = await store.dispatch(
      updateSponsorshipStatus({
        groupId: 'g',
        sponsorshipId: 's-1',
        status: 'completed',
      }),
    );
    expect(result.type).toBe('sponsorship/updateStatus/rejected');
    expect(result.error.message).toBe('update denied');
    expect(store.getState().sponsorship.error).toBeNull();
  });
});

describe('updateSponsorAvailability', () => {
  const arg = {groupId: 'group-1', isAvailable: true};

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(
      updateSponsorAvailability(arg),
    );
    expect(result.payload).toBe('User not authenticated');
    expect(firestoreCalls()).toEqual([]);
  });

  it('rejects when the user document has no data, without writing', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(updateSponsorAvailability(arg));
    expect(firestoreCalls()).toEqual([{op: 'get', path: 'users/user-1'}]);
    expect(result.payload).toBe('User data not found');
    expect(store.getState().sponsorship.error).toBe('User data not found');
  });

  it('writes default settings (maxSponsees 3) when the user has none', async () => {
    respondTo('get', 'users/user-1', docSnapshot('user-1', {displayName: 'X'}));
    const store = buildStore();
    const result: any = await store.dispatch(updateSponsorAvailability(arg));
    expect(firestoreCalls()[1]).toEqual({
      op: 'update',
      path: 'users/user-1',
      data: {
        sponsorSettings: {
          isAvailable: true,
          maxSponsees: 3,
          requirements: [],
          bio: '',
        },
      },
    });
    expect(result.payload).toEqual(arg);
    expect(store.getState().sponsorship).toMatchObject({
      loading: false,
      error: null,
    });
  });

  it('merges isAvailable into existing settings', async () => {
    const existing = {
      isAvailable: true,
      maxSponsees: 1,
      requirements: ['r'],
      bio: 'b',
    };
    respondTo(
      'get',
      'users/user-1',
      docSnapshot('user-1', {sponsorSettings: existing}),
    );
    await buildStore().dispatch(
      updateSponsorAvailability({groupId: 'g', isAvailable: false}),
    );
    expect(firestoreCalls()[1].data).toEqual({
      sponsorSettings: {...existing, isAvailable: false},
    });
  });

  it('rejects with the write error message, or the fallback', async () => {
    respondTo('get', 'users/user-1', docSnapshot('user-1', {}));
    failOn('update', 'users/user-1', new Error('update denied'));
    const store = buildStore();
    const result: any = await store.dispatch(updateSponsorAvailability(arg));
    expect(result.payload).toBe('update denied');

    failOn('update', 'users/user-1', 'x');
    const again: any = await store.dispatch(updateSponsorAvailability(arg));
    expect(again.payload).toBe('Failed to update sponsor availability');
  });
});
