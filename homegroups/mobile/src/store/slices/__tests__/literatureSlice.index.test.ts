/**
 * Characterization of literatureSlice's index query and its two callable
 * thunks at the Firebase boundary: the literature_index query constraints,
 * the client-side search, the callables' data, payloads, state and
 * rejections. Oddities are pinned as they are, with a comment.
 */
import {
  bookmarkForGroup,
  buildStore,
  failOn,
  firebaseCalls,
  loadLiteratureIndex,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
  saveLiterature,
} from './firebaseFakeHarness';

const INDEX = 'literature_index';
const BASE = [
  ['where', 'isApproved', '==', true],
  ['orderBy', 'saveCount', 'desc'],
  ['limit', 50],
];

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
});

const prayer = {
  title: 'Serenity Prayer',
  summary: 'Short prayer',
  tags: ['prayer'],
  saveCount: 3,
};
const guide = {
  title: 'Step guide',
  summary: 'How to work Step Four',
  tags: ['Inventory'],
  saveCount: 9,
};

function respondWithIndex() {
  respondTo(
    'get',
    INDEX,
    querySnapshot([
      {id: 'lit-a', data: {...prayer, id: 'stale'}},
      {id: 'lit-b', data: guide},
    ]),
  );
}

describe('loadLiteratureIndex', () => {
  it('queries approved items by save count, capped at 50', async () => {
    await buildStore().dispatch(loadLiteratureIndex(undefined));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: INDEX, constraints: BASE},
    ]);
  });

  it('appends the program, then the tag, filter after the limit', async () => {
    await buildStore().dispatch(
      loadLiteratureIndex({tag: 'prayer', program: 'AA'}),
    );
    expect(firebaseCalls()).toEqual([
      {
        op: 'get',
        path: INDEX,
        constraints: [
          ...BASE,
          ['where', 'program', '==', 'AA'],
          ['where', 'tags', 'array-contains', 'prayer'],
        ],
      },
    ]);
  });

  it('maps docs with the doc id and stores them by save count', async () => {
    respondWithIndex();
    const store = buildStore();
    const result: any = await store.dispatch(loadLiteratureIndex(undefined));
    expect(result.payload).toEqual([
      {...prayer, id: 'lit-a'},
      {...guide, id: 'lit-b'},
    ]);
    const state = store.getState().literature;
    expect(state.status).toBe('succeeded');
    expect(state.items.ids).toEqual(['lit-b', 'lit-a']);
  });

  // ODDITY: search filters only the 50 fetched items, client-side, and
  // never reads or writes state.searchQuery.
  it('filters by title, summary or tag, case-insensitively', async () => {
    respondWithIndex();
    const store = buildStore();
    const byTag: any = await store.dispatch(
      loadLiteratureIndex({searchQuery: 'INVENT'}),
    );
    expect(byTag.payload.map((i: any) => i.id)).toEqual(['lit-b']);
    const bySummary: any = await store.dispatch(
      loadLiteratureIndex({searchQuery: 'short'}),
    );
    expect(bySummary.payload.map((i: any) => i.id)).toEqual(['lit-a']);
    expect(firebaseCalls()[1].constraints).toEqual(BASE);
    expect(store.getState().literature.searchQuery).toBe('');
    expect(store.getState().literature.items.ids).toEqual(['lit-b', 'lit-a']);
  });

  it('rejects with the message and marks the load failed', async () => {
    failOn('get', INDEX, new Error('index missing'));
    const store = buildStore();
    const result: any = await store.dispatch(loadLiteratureIndex(undefined));
    expect(result.type).toBe('literature/loadIndex/rejected');
    expect(store.getState().literature).toMatchObject({
      status: 'failed',
      error: 'index missing',
    });
    failOn('get', INDEX, {});
    const fallback: any = await store.dispatch(loadLiteratureIndex(undefined));
    expect(fallback.payload).toBe('Failed to load literature');
  });
});

describe('saveLiterature', () => {
  it('calls saveLiteratureItem and tracks the saved id and count', async () => {
    respondWithIndex();
    const store = buildStore();
    await store.dispatch(loadLiteratureIndex(undefined));
    firebaseCalls().length = 0;
    respondTo('callable', 'saveLiteratureItem', {
      data: {saved: true, newCount: 4},
    });
    const result: any = await store.dispatch(
      saveLiterature({literatureId: 'lit-a', save: true}),
    );
    expect(firebaseCalls()).toEqual([
      {
        op: 'callable',
        path: 'saveLiteratureItem',
        data: {literatureId: 'lit-a', save: true},
      },
    ]);
    expect(result.payload).toEqual({
      literatureId: 'lit-a',
      saved: true,
      newCount: 4,
    });
    await store.dispatch(saveLiterature({literatureId: 'lit-a', save: true}));
    let state = store.getState().literature;
    expect(state.savedIds).toEqual(['lit-a']);
    expect(state.items.entities['lit-a']?.saveCount).toBe(4);

    respondTo('callable', 'saveLiteratureItem', {
      data: {saved: false, newCount: 3},
    });
    await store.dispatch(saveLiterature({literatureId: 'lit-a', save: false}));
    state = store.getState().literature;
    expect(state.savedIds).toEqual([]);
    expect(state.items.entities['lit-a']?.saveCount).toBe(3);
  });

  it('rejects with the message or the fallback', async () => {
    failOn('callable', 'saveLiteratureItem', new Error('limit'));
    const store = buildStore();
    const arg = {literatureId: 'lit-a', save: true};
    expect(((await store.dispatch(saveLiterature(arg))) as any).payload).toBe(
      'limit',
    );
    failOn('callable', 'saveLiteratureItem', {});
    expect(((await store.dispatch(saveLiterature(arg))) as any).payload).toBe(
      'Failed to save literature item',
    );
    expect(store.getState().literature.error).toBeNull();
  });
});

describe('bookmarkForGroup', () => {
  const arg = {groupId: 'group-1', literatureId: 'lit-a', note: 'Step 4'};

  // ODDITY: no reducer handles this thunk: group bookmarks in state stay
  // stale until loadGroupBookmarks runs again.
  it('calls bookmarkLiteratureForGroup and leaves state alone', async () => {
    respondTo('callable', 'bookmarkLiteratureForGroup', {
      data: {bookmarked: true},
    });
    const store = buildStore();
    const before = store.getState().literature;
    const result: any = await store.dispatch(bookmarkForGroup(arg));
    expect(firebaseCalls()).toEqual([
      {
        op: 'callable',
        path: 'bookmarkLiteratureForGroup',
        data: {...arg, remove: undefined},
      },
    ]);
    expect(result.payload).toEqual({
      groupId: 'group-1',
      literatureId: 'lit-a',
      bookmarked: true,
    });
    expect(store.getState().literature).toBe(before);
  });

  it('rejects with the message or the fallback', async () => {
    failOn('callable', 'bookmarkLiteratureForGroup', new Error('not admin'));
    const store = buildStore();
    const result: any = await store.dispatch(bookmarkForGroup(arg));
    expect(result.type).toBe('literature/bookmarkForGroup/rejected');
    expect(result.payload).toBe('not admin');
    failOn('callable', 'bookmarkLiteratureForGroup', {});
    expect(((await store.dispatch(bookmarkForGroup(arg))) as any).payload).toBe(
      'Failed to bookmark literature for group',
    );
  });
});
