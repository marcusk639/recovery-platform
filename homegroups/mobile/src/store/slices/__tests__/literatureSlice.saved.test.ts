/**
 * Characterization of literatureSlice's saved-literature and group-bookmark
 * thunks at the Firestore boundary: the users/{uid} read, the bookmarks
 * read, the batched `__name__ in` lookups (order and sequencing), payloads,
 * state and rejections. Oddities are pinned as they are, with a comment.
 */
import {
  buildStore,
  docSnapshot,
  failOn,
  firebaseCalls,
  loadGroupBookmarks,
  loadSavedLiterature,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
  signOut,
} from './firebaseFakeHarness';

const INDEX = 'literature_index';
const BOOKMARKS = 'groups/group-1/literatureBookmarks';
const ids = Array.from({length: 12}, (_, i) => `lit-${i}`);

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
});

/** Answers each `__name__ in` query with the requested ids it knows. */
function respondWithItems(known: string[]) {
  respondTo('get', INDEX, (call: any) => {
    const requested: string[] = call.constraints[0][3];
    return querySnapshot(
      requested
        .filter(id => known.includes(id))
        .map(id => ({id, data: {title: id, saveCount: 1}})),
    );
  });
}

const byName = (batch: string[]) => ({
  op: 'get',
  path: INDEX,
  constraints: [['where', '__name__', 'in', batch]],
});

describe('loadSavedLiterature', () => {
  it('reads the user doc, then looks the ids up in batches of 10', async () => {
    respondTo(
      'get',
      'users/user-1',
      docSnapshot('user-1', {savedLiteratureIds: ids}),
    );
    respondWithItems(ids);
    const store = buildStore();
    const result: any = await store.dispatch(loadSavedLiterature());
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: 'users/user-1'},
      byName(ids.slice(0, 10)),
      byName(ids.slice(10)),
    ]);
    expect(result.payload.savedIds).toEqual(ids);
    expect(result.payload.items.map((i: any) => i.id)).toEqual(ids);
    expect(result.payload.items[0]).toEqual({
      id: 'lit-0',
      title: 'lit-0',
      saveCount: 1,
    });
    expect(store.getState().literature.savedIds).toEqual(ids);
  });

  it('issues the next batch only after the previous one resolves', async () => {
    respondTo(
      'get',
      'users/user-1',
      docSnapshot('user-1', {savedLiteratureIds: ids}),
    );
    let release: (v: unknown) => void = () => {};
    respondTo('get', INDEX, new Promise(resolve => (release = resolve)));
    const pending = buildStore().dispatch(loadSavedLiterature());
    await new Promise(resolve => setImmediate(resolve));
    expect(firebaseCalls()).toHaveLength(2);
    release(querySnapshot([]));
    await pending;
    expect(firebaseCalls()).toHaveLength(3);
  });

  // ODDITY: ids whose index doc is gone stay in savedIds, item-less.
  it('keeps saved ids that no longer resolve to an item', async () => {
    respondTo(
      'get',
      'users/user-1',
      docSnapshot('user-1', {savedLiteratureIds: ['lit-1', 'gone']}),
    );
    respondWithItems(['lit-1']);
    const result: any = await buildStore().dispatch(loadSavedLiterature());
    expect(result.payload.savedIds).toEqual(['lit-1', 'gone']);
    expect(result.payload.items.map((i: any) => i.id)).toEqual(['lit-1']);
  });

  it('skips the lookup when nothing is saved or the user doc is missing', async () => {
    const result: any = await buildStore().dispatch(loadSavedLiterature());
    expect(firebaseCalls()).toEqual([{op: 'get', path: 'users/user-1'}]);
    expect(result.payload).toEqual({savedIds: [], items: []});
  });

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(loadSavedLiterature());
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
  });

  // ODDITY: no pending/rejected reducers: status and error never move.
  it('rejects with the message or the fallback, without touching state', async () => {
    failOn('get', 'users/user-1', new Error('denied'));
    const store = buildStore();
    const result: any = await store.dispatch(loadSavedLiterature());
    expect(result.type).toBe('literature/loadSaved/rejected');
    expect(result.payload).toBe('denied');
    failOn('get', 'users/user-1', {});
    expect(((await store.dispatch(loadSavedLiterature())) as any).payload).toBe(
      'Failed to load saved literature',
    );
    expect(store.getState().literature).toMatchObject({
      status: 'idle',
      error: null,
    });
  });
});

describe('loadGroupBookmarks', () => {
  const bookmark = (literatureId: string) => ({
    literatureId,
    addedBy: 'admin-1',
    addedByName: 'Admin',
  });

  // ODDITY: bookmarks are stored as their data only, without the doc id.
  it('reads the bookmarks, then looks their items up in batches of 10', async () => {
    respondTo(
      'get',
      BOOKMARKS,
      querySnapshot(ids.map(id => ({id: `bm-${id}`, data: bookmark(id)}))),
    );
    respondWithItems(ids);
    const store = buildStore();
    const result: any = await store.dispatch(loadGroupBookmarks('group-1'));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: BOOKMARKS, constraints: []},
      byName(ids.slice(0, 10)),
      byName(ids.slice(10)),
    ]);
    expect(result.payload.groupId).toBe('group-1');
    expect(result.payload.bookmarks).toEqual(ids.map(bookmark));
    expect(result.payload.items).toHaveLength(12);
    const state = store.getState().literature;
    expect(state.groupBookmarks).toEqual({
      'group-1': {items: ids.map(bookmark), loaded: true},
    });
    expect(state.items.ids).toHaveLength(12);
  });

  it('does not need auth and skips the lookup without bookmarks', async () => {
    signOut();
    const result: any = await buildStore().dispatch(
      loadGroupBookmarks('group-1'),
    );
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: BOOKMARKS, constraints: []},
    ]);
    expect(result.payload).toEqual({
      groupId: 'group-1',
      bookmarks: [],
      items: [],
    });
  });

  it('rejects with the message or the fallback, without touching state', async () => {
    failOn('get', BOOKMARKS, new Error('denied'));
    const store = buildStore();
    const result: any = await store.dispatch(loadGroupBookmarks('group-1'));
    expect(result.type).toBe('literature/loadGroupBookmarks/rejected');
    expect(result.payload).toBe('denied');
    failOn('get', BOOKMARKS, {});
    expect(
      ((await store.dispatch(loadGroupBookmarks('group-1'))) as any).payload,
    ).toBe('Failed to load group bookmarks');
    expect(store.getState().literature).toMatchObject({
      groupBookmarks: {},
      error: null,
    });
  });
});
