/**
 * Characterization of intergroupSlice at the Firebase boundary: the
 * intergroups/{id} reads, the batched groups query by document id, the
 * affiliation callables, payloads, state and rejections. Oddities are
 * pinned as they are, with a comment.
 */
import {
  DOCUMENT_ID,
  buildStore,
  docSnapshot,
  failOn,
  firebaseCalls,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
} from './firebaseFakeExtensions';
import intergroup, {
  affiliateGroup,
  deaffiliateGroup,
  loadAffiliatedGroups,
  loadIntergroup,
  selectAffiliatedGroups,
} from '../intergroupSlice';

const IG = 'intergroups/ig-1';
const make = () => buildStore({intergroup});
const ids = (n: number) => Array.from({length: n}, (_, i) => `g${i + 1}`);

beforeEach(() => resetFirebaseFake());

describe('loadIntergroup', () => {
  it('reads the intergroup; a stored id field wins over the doc id', async () => {
    respondTo(
      'get',
      IG,
      docSnapshot('ig-1', {name: 'Metro', maxGroups: 10, id: 'stale'}),
    );
    const store = make();
    const result: any = await store.dispatch(loadIntergroup('ig-1'));
    expect(firebaseCalls()).toEqual([{op: 'get', path: IG}]);
    expect(result.payload).toEqual({id: 'stale', name: 'Metro', maxGroups: 10});
    expect(store.getState().intergroup).toMatchObject({
      status: 'succeeded',
      intergroup: result.payload,
      error: null,
    });
  });

  it('rejects a missing intergroup with "Intergroup not found"', async () => {
    const store = make();
    const result: any = await store.dispatch(loadIntergroup('ig-1'));
    expect(result.payload).toBe('Intergroup not found');
    expect(store.getState().intergroup).toMatchObject({
      status: 'failed',
      error: 'Intergroup not found',
    });
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', IG, new Error('offline'));
    expect(
      ((await make().dispatch(loadIntergroup('ig-1'))) as any).payload,
    ).toBe('offline');
    failOn('get', IG, {});
    expect(
      ((await make().dispatch(loadIntergroup('ig-1'))) as any).payload,
    ).toBe('Failed to load intergroup');
  });
});

describe('loadAffiliatedGroups', () => {
  it('queries groups by document id in sequential batches of ten', async () => {
    respondTo('get', IG, docSnapshot('ig-1', {affiliatedGroupIds: ids(12)}));
    respondTo('get', 'groups', (call: any) =>
      querySnapshot(
        call.constraints[0][3].map((id: string) => ({id, data: {name: id}})),
      ),
    );
    const store = make();
    const result: any = await store.dispatch(loadAffiliatedGroups('ig-1'));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: IG},
      {
        op: 'get',
        path: 'groups',
        constraints: [['where', DOCUMENT_ID, 'in', ids(10)]],
      },
      {
        op: 'get',
        path: 'groups',
        constraints: [['where', DOCUMENT_ID, 'in', ['g11', 'g12']]],
      },
    ]);
    expect(result.payload).toHaveLength(12);
    expect(result.payload[0]).toEqual({id: 'g1', name: 'g1'});
    expect(selectAffiliatedGroups(store.getState() as any)).toHaveLength(12);
  });

  it('returns no groups, without querying, for a missing or empty intergroup', async () => {
    expect(
      ((await make().dispatch(loadAffiliatedGroups('ig-1'))) as any).payload,
    ).toEqual([]);
    respondTo('get', IG, docSnapshot('ig-1', {}));
    expect(
      ((await make().dispatch(loadAffiliatedGroups('ig-1'))) as any).payload,
    ).toEqual([]);
    expect(firebaseCalls().map(c => c.path)).toEqual([IG, IG]);
  });

  it('rejects when the groups query fails', async () => {
    respondTo('get', IG, docSnapshot('ig-1', {affiliatedGroupIds: ['g1']}));
    failOn('get', 'groups', new Error('rules'));
    const store = make();
    const result: any = await store.dispatch(loadAffiliatedGroups('ig-1'));
    expect(result.payload).toBe('rules');
    expect(store.getState().intergroup).toMatchObject({
      status: 'failed',
      error: 'rules',
    });
    failOn('get', 'groups', {});
    expect(
      ((await make().dispatch(loadAffiliatedGroups('ig-1'))) as any).payload,
    ).toBe('Failed to load affiliated groups');
  });

  // Oddity: both loads share one status and error, so either overwrites the other.
  it("clears loadIntergroup's error when it succeeds", async () => {
    const store = make();
    await store.dispatch(loadIntergroup('ig-1'));
    await store.dispatch(loadAffiliatedGroups('ig-1'));
    expect(store.getState().intergroup).toMatchObject({
      status: 'succeeded',
      error: null,
    });
  });
});

describe('affiliateGroup and deaffiliateGroup', () => {
  const arg = {intergroupId: 'ig-1', groupId: 'g1'};

  it('call their callables with the ids and leave state alone', async () => {
    const store = make();
    const before = store.getState();
    await store.dispatch(affiliateGroup(arg));
    await store.dispatch(deaffiliateGroup(arg));
    expect(firebaseCalls()).toEqual([
      {op: 'callable', path: 'affiliateGroupToIntergroup', data: arg},
      {op: 'callable', path: 'deaffiliateGroupFromIntergroup', data: arg},
    ]);
    expect(store.getState()).toEqual(before);
  });

  it('reject with the callable error message, or the fallback', async () => {
    failOn('callable', 'affiliateGroupToIntergroup', new Error('limit'));
    failOn('callable', 'deaffiliateGroupFromIntergroup', {});
    const store = make();
    expect(((await store.dispatch(affiliateGroup(arg))) as any).payload).toBe(
      'limit',
    );
    expect(((await store.dispatch(deaffiliateGroup(arg))) as any).payload).toBe(
      'Failed to deaffiliate group',
    );
    expect(store.getState().intergroup.error).toBeNull();
  });
});
