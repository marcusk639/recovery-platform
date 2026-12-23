/**
 * Characterization of sponsorshipSlice's sponsorship-request thunks
 * (request, accept, reject) at the Firestore boundary: reads, guards, the
 * order and shape of writes, payloads, state and rejections. Oddities are
 * pinned as they are, with a comment.
 */
import {
  REQUESTS,
  REQUEST_ARG,
  SERVER_TIMESTAMP,
  acceptSponsorshipRequest,
  buildStore,
  docSnapshot,
  failOn,
  firestoreCalls,
  querySnapshot,
  rejectSponsorshipRequest,
  requestSponsorship,
  resetSponsorshipHarness,
  respondTo,
  signInAs,
  signOut,
  storeWithRequest,
  storedRequest,
} from './sponsorshipHarness';

const arg = REQUEST_ARG;
const one = querySnapshot([{id: 'x', data: {}}]);

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
});

describe('requestSponsorship', () => {
  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(requestSponsorship(arg));
    expect(result.payload).toBe('User not authenticated');
    expect(firestoreCalls()).toEqual([]);
  });

  // ODDITY: the target sponsor's availability is never checked.
  it('checks active sponsorships and pending requests, writes the request, then re-reads it', async () => {
    respondTo(
      'get',
      `${REQUESTS}/auto-id-1`,
      docSnapshot('auto-id-1', storedRequest),
    );
    const store = buildStore();
    const result: any = await store.dispatch(requestSponsorship(arg));
    expect(firestoreCalls()).toEqual([
      {
        op: 'get',
        path: 'sponsorships',
        constraints: [
          ['where', 'groupId', '==', 'group-1'],
          ['where', 'sponseeId', '==', 'user-1'],
          ['where', 'status', '==', 'active'],
        ],
      },
      {
        op: 'get',
        path: REQUESTS,
        constraints: [
          ['where', 'sponseeId', '==', 'user-1'],
          ['where', 'status', '==', 'pending'],
        ],
      },
      {
        op: 'set',
        path: `${REQUESTS}/auto-id-1`,
        data: {
          id: 'auto-id-1',
          sponsorId: 'sponsor-1',
          sponseeId: 'user-1',
          sponseeName: 'Test User',
          message: 'Please',
          status: 'pending',
          createdAt: SERVER_TIMESTAMP,
        },
      },
      {op: 'get', path: `${REQUESTS}/auto-id-1`},
    ]);
    expect(result.payload).toEqual({
      groupId: 'group-1',
      sponsorId: 'sponsor-1',
      request: {id: 'auto-id-1', ...storedRequest},
    });
    // ODDITY: the state entity drops sponsorId.
    const state = store.getState().sponsorship;
    expect(state.loading).toBe(false);
    expect(state.sponsorshipRequests.entities['auto-id-1']).toEqual({
      id: 'auto-id-1',
      sponseeId: 'user-1',
      sponseeName: 'Test User',
      message: 'Please',
      status: 'pending',
      createdAt: storedRequest.createdAt,
    });
  });

  it('writes sponseeName Anonymous when the user has no display name', async () => {
    signInAs({uid: 'user-1', displayName: null});
    await buildStore().dispatch(requestSponsorship(arg));
    expect((firestoreCalls()[2].data as any).sponseeName).toBe('Anonymous');
  });

  it('refuses a sponsee with an active sponsorship (checked before pending) without writing', async () => {
    respondTo('get', 'sponsorships', one);
    respondTo('get', REQUESTS, one);
    const result: any = await buildStore().dispatch(requestSponsorship(arg));
    expect(result.payload).toBe('You already have an active sponsor');
    expect(firestoreCalls().map(c => c.op)).toEqual(['get', 'get']);
  });

  it('refuses a sponsee with a pending request without writing', async () => {
    respondTo('get', REQUESTS, one);
    const store = buildStore();
    const result: any = await store.dispatch(requestSponsorship(arg));
    expect(result.payload).toBe(
      'You already have a pending sponsorship request',
    );
    expect(store.getState().sponsorship.error).toBe(result.payload);
    expect(firestoreCalls()).toHaveLength(2);
  });

  // ODDITY: the request is already written when this rejects.
  it('rejects with "Failed to create request" when the re-read finds no data', async () => {
    const result: any = await buildStore().dispatch(requestSponsorship(arg));
    expect(firestoreCalls().map(c => c.op)).toEqual([
      'get',
      'get',
      'set',
      'get',
    ]);
    expect(result.payload).toBe('Failed to create request');
  });

  it('rejects with the write error message, or the fallback', async () => {
    failOn('set', `${REQUESTS}/auto-id-1`, new Error('set denied'));
    const store = buildStore();
    expect(
      ((await store.dispatch(requestSponsorship(arg))) as any).payload,
    ).toBe('set denied');
    failOn('get', 'sponsorships', 42);
    expect(
      ((await store.dispatch(requestSponsorship(arg))) as any).payload,
    ).toBe('Failed to request sponsorship');
  });
});

describe('acceptSponsorshipRequest', () => {
  const accept = {groupId: 'group-1', requestId: 'req-1'};

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(
      acceptSponsorshipRequest(accept),
    );
    expect(result.payload).toBe('User not authenticated');
    expect(firestoreCalls()).toEqual([]);
  });

  // ODDITY: two separate writes, no batch or transaction.
  it('reads the request and sponsor, marks it accepted, then creates the sponsorship', async () => {
    const store = await storeWithRequest();
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    respondTo(
      'get',
      'users/user-1',
      docSnapshot('user-1', {displayName: 'Doc Name'}),
    );
    const result: any = await store.dispatch(acceptSponsorshipRequest(accept));
    const sponsorship = {
      id: 'auto-id-2',
      groupId: 'group-1',
      sponsorId: 'user-1',
      sponsorName: 'Doc Name',
      sponseeId: 'user-1',
      sponseeName: 'Test User',
      status: 'active',
      startDate: SERVER_TIMESTAMP,
      createdAt: SERVER_TIMESTAMP,
      updatedAt: SERVER_TIMESTAMP,
    };
    expect(firestoreCalls()).toEqual([
      {op: 'get', path: `${REQUESTS}/req-1`},
      {op: 'get', path: 'users/user-1'},
      {op: 'update', path: `${REQUESTS}/req-1`, data: {status: 'accepted'}},
      {op: 'set', path: 'sponsorships/auto-id-2', data: sponsorship},
    ]);
    // ODDITY: the payload carries server-timestamp sentinels, and the new
    // sponsorship is not added to state.sponsorships.
    expect(result.payload).toEqual({
      groupId: 'group-1',
      requestId: 'req-1',
      sponsorship,
    });
    const state = store.getState().sponsorship;
    expect(state.sponsorshipRequests.entities['req-1']?.status).toBe(
      'accepted',
    );
    expect(state.sponsorships.ids).toEqual([]);
  });

  it('falls back to the auth display name, then Unknown, for sponsorName', async () => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    const store = buildStore();
    await store.dispatch(acceptSponsorshipRequest(accept));
    expect((firestoreCalls()[3].data as any).sponsorName).toBe('Test User');
    signInAs({uid: 'user-1', displayName: null});
    await store.dispatch(acceptSponsorshipRequest(accept));
    expect((firestoreCalls()[7].data as any).sponsorName).toBe('Unknown');
  });

  it.each([
    [undefined, 'Request not found'],
    [{...storedRequest, status: 'rejected'}, 'Request already processed'],
  ])('rejects (%#) without writing: %s', async (data, message) => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', data));
    const result: any = await buildStore().dispatch(
      acceptSponsorshipRequest(accept),
    );
    expect(result.payload).toBe(message);
    expect(firestoreCalls()).toEqual([{op: 'get', path: `${REQUESTS}/req-1`}]);
  });

  // ODDITY: a failed sponsorship write leaves the request marked accepted.
  it('rejects with the error message after the request was already updated', async () => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    failOn('set', 'sponsorships/auto-id-1', new Error('set denied'));
    const store = buildStore();
    const result: any = await store.dispatch(acceptSponsorshipRequest(accept));
    expect(firestoreCalls().map(c => c.op)).toEqual([
      'get',
      'get',
      'update',
      'set',
    ]);
    expect(result.payload).toBe('set denied');
    failOn('get', `${REQUESTS}/req-1`, undefined);
    expect(
      ((await store.dispatch(acceptSponsorshipRequest(accept))) as any).payload,
    ).toBe('Failed to accept sponsorship request');
  });
});

describe('rejectSponsorshipRequest', () => {
  const reject = {groupId: 'group-1', requestId: 'req-1'};

  it('reads the request and marks it rejected, in state too', async () => {
    const store = await storeWithRequest();
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    const result: any = await store.dispatch(rejectSponsorshipRequest(reject));
    expect(firestoreCalls()).toEqual([
      {op: 'get', path: `${REQUESTS}/req-1`},
      {op: 'update', path: `${REQUESTS}/req-1`, data: {status: 'rejected'}},
    ]);
    expect(result.payload).toEqual(reject);
    expect(
      store.getState().sponsorship.sponsorshipRequests.entities['req-1']
        ?.status,
    ).toBe('rejected');
  });

  it.each([
    [undefined, 'Request not found'],
    [{...storedRequest, status: 'accepted'}, 'Request already processed'],
  ])('rejects (%#) without writing: %s', async (data, message) => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', data));
    const result: any = await buildStore().dispatch(
      rejectSponsorshipRequest(reject),
    );
    expect(result.payload).toBe(message);
    expect(firestoreCalls()).toHaveLength(1);
  });

  it('rejects with the write error message, or the fallback', async () => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    failOn('update', `${REQUESTS}/req-1`, new Error('update denied'));
    const store = buildStore();
    expect(
      ((await store.dispatch(rejectSponsorshipRequest(reject))) as any).payload,
    ).toBe('update denied');
    failOn('update', `${REQUESTS}/req-1`, 'x');
    expect(
      ((await store.dispatch(rejectSponsorshipRequest(reject))) as any).payload,
    ).toBe('Failed to reject sponsorship request');
  });
});
