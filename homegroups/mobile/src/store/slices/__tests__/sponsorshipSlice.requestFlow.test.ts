/**
 * Characterization of two request-flow paths the main request specs leave
 * open: requestSponsorship's two guard reads run in parallel, and
 * acceptSponsorshipRequest rejects, before writing anything, when the
 * sponsor's user document cannot be read.
 */
import {
  REQUESTS,
  REQUEST_ARG,
  acceptSponsorshipRequest,
  buildStore,
  docSnapshot,
  failOn,
  firestoreCalls,
  querySnapshot,
  requestSponsorship,
  resetSponsorshipHarness,
  respondTo,
  storedRequest,
} from './sponsorshipHarness';

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return {promise, resolve};
}

/** Lets every queued promise callback run. */
const flush = () => new Promise(r => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
});

describe('requestSponsorship guard reads', () => {
  it('starts both reads before either resolves', async () => {
    const active = deferred<unknown>();
    const pending = deferred<unknown>();
    respondTo('get', 'sponsorships', active.promise);
    respondTo('get', REQUESTS, pending.promise);

    const result = buildStore().dispatch(requestSponsorship(REQUEST_ARG));
    await flush();
    expect(firestoreCalls().map(c => c.path)).toEqual([
      'sponsorships',
      REQUESTS,
    ]);

    active.resolve(querySnapshot([]));
    pending.resolve(querySnapshot([{id: 'p', data: {}}]));
    const action: any = await result;
    expect(action.payload).toBe(
      'You already have a pending sponsorship request',
    );
  });
});

describe('acceptSponsorshipRequest sponsor lookup', () => {
  const accept = {groupId: 'group-1', requestId: 'req-1'};

  it('rejects with the users/{uid} read error, before any write', async () => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    failOn('get', 'users/user-1', new Error('profile denied'));
    const store = buildStore();
    const result: any = await store.dispatch(acceptSponsorshipRequest(accept));

    expect(firestoreCalls()).toEqual([
      {op: 'get', path: `${REQUESTS}/req-1`},
      {op: 'get', path: 'users/user-1'},
    ]);
    expect(result.type).toBe('sponsorship/acceptRequest/rejected');
    expect(result.payload).toBe('profile denied');
    expect(store.getState().sponsorship).toMatchObject({
      loading: false,
      error: 'profile denied',
    });
  });

  it('rejects with the fallback when the read fails with a non-Error', async () => {
    respondTo('get', `${REQUESTS}/req-1`, docSnapshot('req-1', storedRequest));
    failOn('get', 'users/user-1', {code: 'unavailable'});
    const result: any = await buildStore().dispatch(
      acceptSponsorshipRequest(accept),
    );
    expect(result.payload).toBe('Failed to accept sponsorship request');
    expect(firestoreCalls()).toHaveLength(2);
  });
});
