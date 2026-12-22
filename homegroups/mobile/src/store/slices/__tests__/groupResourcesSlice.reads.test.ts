/**
 * Characterization of groupResourcesSlice's load and delete thunks at the
 * Firebase boundary: the resources query, document mapping, the delete
 * callable, payloads, state and rejections. Oddities are pinned as they
 * are, with a comment.
 */
import {
  buildStore,
  deleteGroupResource,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  loadGroupResources,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
} from './firebaseFakeHarness';

const RESOURCES = 'groups/group-1/resources';

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
});

const newer = {
  groupId: 'group-1',
  title: 'Newer',
  isActive: true,
  createdAt: fakeTimestamp('2026-02-01T00:00:00Z'),
};
const older = {
  groupId: 'group-1',
  title: 'Older',
  isActive: true,
  createdAt: fakeTimestamp('2026-01-01T00:00:00Z'),
};

describe('loadGroupResources', () => {
  it('queries active resources newest first', async () => {
    await buildStore().dispatch(loadGroupResources('group-1'));
    expect(firebaseCalls()).toEqual([
      {
        op: 'get',
        path: RESOURCES,
        constraints: [
          ['where', 'isActive', '==', true],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
    ]);
  });

  // ODDITY: the doc id overrides any stored `id` field.
  it('maps docs with the doc id and stores them under the group', async () => {
    respondTo(
      'get',
      RESOURCES,
      querySnapshot([
        {id: 'r2', data: {...newer, id: 'stale-id'}},
        {id: 'r1', data: older},
      ]),
    );
    const store = buildStore();
    const result: any = await store.dispatch(loadGroupResources('group-1'));
    expect(result.payload).toEqual({
      groupId: 'group-1',
      resources: [
        {...newer, id: 'r2'},
        {...older, id: 'r1'},
      ],
    });
    const state = store.getState().groupResources;
    expect(state.status).toBe('succeeded');
    expect(state.error).toBeNull();
    expect(state.groupResourceIds).toEqual({'group-1': ['r2', 'r1']});
    expect(state.resources.ids).toEqual(['r2', 'r1']);
  });

  // ODDITY: a reload replaces the group's id list but upserts entities, so
  // a resource that disappeared stays in the entity table.
  it('keeps entities that a reload no longer returns', async () => {
    respondTo(
      'get',
      RESOURCES,
      querySnapshot([
        {id: 'r2', data: newer},
        {id: 'r1', data: older},
      ]),
    );
    const store = buildStore();
    await store.dispatch(loadGroupResources('group-1'));
    respondTo('get', RESOURCES, querySnapshot([{id: 'r2', data: newer}]));
    await store.dispatch(loadGroupResources('group-1'));
    const state = store.getState().groupResources;
    expect(state.groupResourceIds).toEqual({'group-1': ['r2']});
    expect(state.resources.ids).toEqual(['r2', 'r1']);
  });

  it('rejects with the error message and marks the load failed', async () => {
    failOn('get', RESOURCES, new Error('denied'));
    const store = buildStore();
    const result: any = await store.dispatch(loadGroupResources('group-1'));
    expect(result.type).toBe('groupResources/load/rejected');
    expect(result.payload).toBe('denied');
    expect(store.getState().groupResources).toMatchObject({
      status: 'failed',
      error: 'denied',
    });
  });

  it('falls back to a fixed message when the error has none', async () => {
    failOn('get', RESOURCES, {});
    const result: any = await buildStore().dispatch(
      loadGroupResources('group-1'),
    );
    expect(result.payload).toBe('Failed to load group resources');
  });
});

describe('deleteGroupResource', () => {
  const arg = {groupId: 'group-1', resourceId: 'r1'};

  it('calls the deleteGroupResource callable and drops the resource', async () => {
    respondTo(
      'get',
      RESOURCES,
      querySnapshot([
        {id: 'r2', data: newer},
        {id: 'r1', data: older},
      ]),
    );
    const store = buildStore();
    await store.dispatch(loadGroupResources('group-1'));
    firebaseCalls().length = 0;
    const result: any = await store.dispatch(deleteGroupResource(arg));
    expect(firebaseCalls()).toEqual([
      {op: 'callable', path: 'deleteGroupResource', data: arg},
    ]);
    expect(result.payload).toEqual(arg);
    const state = store.getState().groupResources;
    expect(state.groupResourceIds).toEqual({'group-1': ['r2']});
    expect(state.resources.ids).toEqual(['r2']);
  });

  // ODDITY: no rejected reducer: the message rides on the action only.
  it('rejects with the message without touching state', async () => {
    failOn('callable', 'deleteGroupResource', new Error('not admin'));
    const store = buildStore();
    const result: any = await store.dispatch(deleteGroupResource(arg));
    expect(result.type).toBe('groupResources/delete/rejected');
    expect(result.payload).toBe('not admin');
    expect(store.getState().groupResources.error).toBeNull();
  });

  it('falls back to a fixed message when the error has none', async () => {
    failOn('callable', 'deleteGroupResource', {});
    const result: any = await buildStore().dispatch(deleteGroupResource(arg));
    expect(result.payload).toBe('Failed to delete group resource');
  });
});
