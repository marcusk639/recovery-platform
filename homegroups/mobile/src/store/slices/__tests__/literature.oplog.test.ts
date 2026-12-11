/**
 * literatureSlice against the normalized Firebase operation log: the index
 * query (constraint order matters), saved and bookmarked items fetched by
 * document id in batches of ten, and the two callables.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the slice moves to the modular API.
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
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  bookmarkForGroup,
  loadGroupBookmarks,
  loadLiteratureIndex,
  loadSavedLiterature,
  saveLiterature,
} from '../literatureSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

const ids = (n: number) => Array.from({length: n}, (_, i) => `lit${i + 1}`);

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

describe('loadLiteratureIndex', () => {
  it('queries approved items by save count, then the program and tag filters', async () => {
    await run(loadLiteratureIndex({program: 'AA', tag: 'step'}));

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'literature_index',
        constraints: [
          ['where', 'isApproved', '==', true],
          ['orderBy', 'saveCount', 'desc'],
          ['limit', 50],
          ['where', 'program', '==', 'AA'],
          ['where', 'tags', 'array-contains', 'step'],
        ],
      },
    ]);
  });

  it('without options runs only the base query and filters search text client-side', async () => {
    const item = (title: string, saveCount: number) => ({
      title,
      summary: '',
      tags: [],
      isApproved: true,
      saveCount,
    });
    seedDoc('literature_index/a', item('Living Sober', 2));
    seedDoc('literature_index/b', item('Came to Believe', 1));

    const all = await run(loadLiteratureIndex(undefined));
    expect(all.payload.map((i: any) => i.id)).toEqual(['a', 'b']);
    expect(getOpLog()[0].constraints).toEqual([
      ['where', 'isApproved', '==', true],
      ['orderBy', 'saveCount', 'desc'],
      ['limit', 50],
    ]);

    const found = await run(loadLiteratureIndex({searchQuery: 'sober'}));
    expect(found.payload.map((i: any) => i.id)).toEqual(['a']);
  });
});

describe('loadSavedLiterature', () => {
  it('reads the saved ids from the user and fetches them by document id, ten per query', async () => {
    const saved = ids(12);
    seedDoc('users/u1', {savedLiteratureIds: saved});
    seedDoc('literature_index/lit1', {title: 'One'});
    seedDoc('literature_index/lit11', {title: 'Eleven'});

    const action = await run(loadSavedLiterature());

    expect(action.payload).toEqual({
      savedIds: saved,
      items: [
        {id: 'lit1', title: 'One'},
        {id: 'lit11', title: 'Eleven'},
      ],
    });
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1'},
      {
        op: 'getDocs',
        path: 'literature_index',
        constraints: [['where', '__name__', 'in', saved.slice(0, 10)]],
      },
      {
        op: 'getDocs',
        path: 'literature_index',
        constraints: [['where', '__name__', 'in', saved.slice(10)]],
      },
    ]);
  });

  it('stops after the user read when nothing is saved', async () => {
    seedDoc('users/u1', {});

    const action = await run(loadSavedLiterature());

    expect(action.payload).toEqual({savedIds: [], items: []});
    expect(getOpLog()).toEqual([{op: 'get', path: 'users/u1'}]);
  });

  it('refuses when signed out', async () => {
    setCurrentUser(null);

    const action = await run(loadSavedLiterature());

    expect(action.payload).toBe('Not authenticated');
    expect(getOpLog()).toEqual([]);
  });
});

describe('loadGroupBookmarks', () => {
  it('reads the bookmarks, then their items by document id in batches of ten', async () => {
    const bookmarked = ids(11);
    bookmarked.forEach(id =>
      seedDoc(`groups/g1/literatureBookmarks/${id}`, {literatureId: id}),
    );
    seedDoc('literature_index/lit2', {title: 'Two'});

    const action = await run(loadGroupBookmarks('g1'));

    expect(action.payload.groupId).toBe('g1');
    expect(action.payload.items).toEqual([{id: 'lit2', title: 'Two'}]);
    const log = getOpLog();
    expect(log[0]).toEqual({
      op: 'getDocs',
      path: 'groups/g1/literatureBookmarks',
      constraints: [],
    });
    const sent = action.payload.bookmarks.map((b: any) => b.literatureId);
    expect(log.slice(1)).toEqual([
      {
        op: 'getDocs',
        path: 'literature_index',
        constraints: [['where', '__name__', 'in', sent.slice(0, 10)]],
      },
      {
        op: 'getDocs',
        path: 'literature_index',
        constraints: [['where', '__name__', 'in', sent.slice(10)]],
      },
    ]);
  });

  it('runs no item query for a group without bookmarks', async () => {
    await run(loadGroupBookmarks('g1'));

    expect(getOpLog()).toHaveLength(1);
  });
});

describe('callables', () => {
  it('saveLiterature calls saveLiteratureItem and returns its result', async () => {
    seedCall('saveLiteratureItem', {saved: true, newCount: 3});

    const action = await run(
      saveLiterature({literatureId: 'lit1', save: true}),
    );

    expect(action.payload).toEqual({
      literatureId: 'lit1',
      saved: true,
      newCount: 3,
    });
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'saveLiteratureItem',
        data: {literatureId: 'lit1', save: true},
      },
    ]);
  });

  it('bookmarkForGroup calls bookmarkLiteratureForGroup with the note and remove flag', async () => {
    seedCall('bookmarkLiteratureForGroup', {bookmarked: false});

    const action = await run(
      bookmarkForGroup({
        groupId: 'g1',
        literatureId: 'lit1',
        note: 'n',
        remove: true,
      }),
    );

    expect(action.payload).toEqual({
      groupId: 'g1',
      literatureId: 'lit1',
      bookmarked: false,
    });
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'bookmarkLiteratureForGroup',
        data: {groupId: 'g1', literatureId: 'lit1', note: 'n', remove: true},
      },
    ]);
  });

  it('a failed callable rejects with its message', async () => {
    failNext('call', new Error('nope'), 'saveLiteratureItem');

    const action = await run(
      saveLiterature({literatureId: 'lit1', save: false}),
    );

    expect(action.payload).toBe('nope');
  });
});
