/**
 * Characterization of stepWorkSlice's step-note thunks at the Firestore
 * boundary: users/{uid}/stepNotes paths, written data, write options,
 * document mapping, payloads, state and rejections. Oddities are pinned
 * as they are, with a comment.
 */
import {
  buildStore,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  loadStepNotes,
  now,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
  saveStepNote,
  signOut,
} from './firebaseFakeHarness';

const NOTES = 'users/user-1/stepNotes';

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
});

describe('saveStepNote', () => {
  const arg = {step: 4, content: 'Inventory', isPrivate: false};
  const note = {...arg, updatedAt: now()};

  it('merges the note into stepNotes/{step} and stores it', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(saveStepNote(arg));
    expect(firebaseCalls()).toEqual([
      {op: 'set', path: `${NOTES}/4`, data: note, options: {merge: true}},
    ]);
    expect(result.payload).toEqual(note);
    expect(store.getState().stepWork).toMatchObject({
      notes: {4: note},
      loading: false,
    });
  });

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const store = buildStore();
    const result: any = await store.dispatch(saveStepNote(arg));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().stepWork.error).toBe('Not authenticated');
  });

  it('rejects with the write error and keeps the old notes', async () => {
    failOn('set', `${NOTES}/4`, new Error('rules'));
    const store = buildStore();
    const result: any = await store.dispatch(saveStepNote(arg));
    expect(result.type).toBe('stepWork/saveStepNote/rejected');
    expect(store.getState().stepWork).toMatchObject({
      notes: {},
      error: 'rules',
    });
  });
});

describe('loadStepNotes', () => {
  const updatedAt = fakeTimestamp('2026-03-02T00:00:00Z');

  it('reads every note of the signed-in user, unfiltered', async () => {
    await buildStore().dispatch(loadStepNotes(undefined));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: NOTES, constraints: []},
    ]);
  });

  it('reads another user (sponsor view) into the same notes state', async () => {
    signOut();
    respondTo(
      'get',
      'users/sponsee-9/stepNotes',
      querySnapshot([
        {id: '2', data: {step: 2, content: 'x', isPrivate: false, updatedAt}},
      ]),
    );
    const store = buildStore();
    await store.dispatch(loadStepNotes('sponsee-9'));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: 'users/sponsee-9/stepNotes', constraints: []},
    ]);
    expect(Object.keys(store.getState().stepWork.notes)).toEqual(['2']);
  });

  // ODDITY: notes are keyed by the stored `step` field, not the doc id.
  it('maps notes by their step field with defaults, replacing state', async () => {
    respondTo(
      'get',
      NOTES,
      querySnapshot([
        {
          id: '1',
          data: {step: 1, content: 'a', isPrivate: false, updatedAt, x: 1},
        },
        {id: 'misfiled', data: {step: 6, updatedAt}},
      ]),
    );
    const store = buildStore();
    await store.dispatch(
      saveStepNote({step: 9, content: 'b', isPrivate: true}),
    );
    const result: any = await store.dispatch(loadStepNotes(undefined));
    const notes = {
      1: {step: 1, content: 'a', updatedAt, isPrivate: false},
      6: {step: 6, content: '', updatedAt, isPrivate: true},
    };
    expect(result.payload).toEqual(notes);
    expect(store.getState().stepWork).toMatchObject({notes, loading: false});
    expect(Object.keys(store.getState().stepWork.notes)).toEqual(['1', '6']);
  });

  it('rejects unauthenticated callers before touching Firestore', async () => {
    signOut();
    const result: any = await buildStore().dispatch(loadStepNotes(undefined));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
  });

  it('rejects with the read error and clears loading', async () => {
    failOn('get', NOTES, new Error('denied'));
    const store = buildStore();
    const result: any = await store.dispatch(loadStepNotes(undefined));
    expect(result.type).toBe('stepWork/loadStepNotes/rejected');
    expect(result.payload).toBe('denied');
    expect(store.getState().stepWork).toMatchObject({
      loading: false,
      error: 'denied',
    });
  });
});
