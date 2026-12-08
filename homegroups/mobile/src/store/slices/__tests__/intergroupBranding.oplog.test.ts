/**
 * intergroupSlice and brandingSlice against the normalized Firebase operation
 * log: reads, the documentId 'in' batches of 10, the affiliation callables,
 * and every not-found / skip path.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {configureStore} from '@reduxjs/toolkit';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import intergroupReducer, {
  affiliateGroup,
  deaffiliateGroup,
  loadAffiliatedGroups,
  loadIntergroup,
} from '../intergroupSlice';
import brandingReducer, {loadBrandingForUser} from '../brandingSlice';

const makeStore = () =>
  configureStore({
    reducer: {intergroup: intergroupReducer, branding: brandingReducer},
  });

beforeEach(() => {
  resetOpLog();
});

describe('loadIntergroup', () => {
  it('reads intergroups/{id}', async () => {
    seedDoc('intergroups/i1', {name: 'Metro'});
    const action = await makeStore().dispatch(loadIntergroup('i1'));
    expect(getOpLog()).toEqual([{op: 'get', path: 'intergroups/i1'}]);
    expect(action.payload).toEqual({id: 'i1', name: 'Metro'});
  });

  it('rejects a missing intergroup', async () => {
    const action = await makeStore().dispatch(loadIntergroup('i1'));
    expect(action.payload).toBe('Intergroup not found');
  });
});

describe('loadAffiliatedGroups', () => {
  it('queries groups by documentId in batches of 10, in order', async () => {
    const ids = Array.from({length: 12}, (_, i) => `g${i}`);
    seedDoc('intergroups/i1', {affiliatedGroupIds: ids});
    ids.forEach(id => seedDoc(`groups/${id}`, {name: id.toUpperCase()}));

    const action = await makeStore().dispatch(loadAffiliatedGroups('i1'));

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['get', 'intergroups/i1'],
      ['getDocs', 'groups'],
      ['getDocs', 'groups'],
    ]);
    expect(log[1].constraints).toEqual([
      ['where', '__name__', 'in', ids.slice(0, 10)],
    ]);
    expect(log[2].constraints).toEqual([
      ['where', '__name__', 'in', ids.slice(10)],
    ]);
    expect((action.payload as any[]).map(g => [g.id, g.name])).toEqual(
      ids.map(id => [id, id.toUpperCase()]),
    );
  });

  it('is empty with no query for a missing intergroup or no affiliations', async () => {
    let action = await makeStore().dispatch(loadAffiliatedGroups('i1'));
    expect(action.payload).toEqual([]);
    seedDoc('intergroups/i1', {affiliatedGroupIds: []});
    action = await makeStore().dispatch(loadAffiliatedGroups('i1'));
    expect(action.payload).toEqual([]);
    expect(getOpLog().map(e => e.op)).toEqual(['get', 'get']);
  });

  it('rejects with the read error', async () => {
    failNext('get', new Error('denied'), 'intergroups/i1');
    const action = await makeStore().dispatch(loadAffiliatedGroups('i1'));
    expect(action.payload).toBe('denied');
  });
});

describe('affiliation callables', () => {
  it('affiliate and deaffiliate pass {intergroupId, groupId}', async () => {
    const store = makeStore();
    await store.dispatch(affiliateGroup({intergroupId: 'i1', groupId: 'g1'}));
    await store.dispatch(deaffiliateGroup({intergroupId: 'i1', groupId: 'g2'}));

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'affiliateGroupToIntergroup',
        data: {intergroupId: 'i1', groupId: 'g1'},
      },
      {
        op: 'call',
        path: 'deaffiliateGroupFromIntergroup',
        data: {intergroupId: 'i1', groupId: 'g2'},
      },
    ]);
  });

  it('reject with the callable error', async () => {
    const store = makeStore();
    failNext('call', new Error('not-owner'), 'affiliateGroupToIntergroup');
    failNext('call', new Error('not-owner'), 'deaffiliateGroupFromIntergroup');
    const a = await store.dispatch(
      affiliateGroup({intergroupId: 'i1', groupId: 'g1'}),
    );
    const d = await store.dispatch(
      deaffiliateGroup({intergroupId: 'i1', groupId: 'g1'}),
    );
    expect([a.payload, d.payload]).toEqual(['not-owner', 'not-owner']);
  });
});

describe('loadBrandingForUser', () => {
  it('follows group → intergroup → approved branding', async () => {
    seedDoc('groups/g1', {name: 'A'});
    seedDoc('groups/g2', {orgId: 'i1'});
    seedDoc('intergroups/i1', {brandingId: 'b1'});
    seedDoc('branding/b1', {status: 'approved', primaryColor: '#123456'});

    const action = await makeStore().dispatch(
      loadBrandingForUser(['g0', 'g1', 'g2', 'g3']),
    );

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'groups/g0'},
      {op: 'get', path: 'groups/g1'},
      {op: 'get', path: 'groups/g2'},
      {op: 'get', path: 'intergroups/i1'},
      {op: 'get', path: 'branding/b1'},
    ]);
    expect(action.payload).toEqual({
      id: 'b1',
      status: 'approved',
      primaryColor: '#123456',
    });
  });

  it('skips unapproved branding and stops after five groups', async () => {
    ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].forEach(id =>
      seedDoc(`groups/${id}`, {orgId: 'i1'}),
    );
    seedDoc('intergroups/i1', {brandingId: 'b1'});
    seedDoc('branding/b1', {status: 'pending'});

    const action = await makeStore().dispatch(
      loadBrandingForUser(['g1', 'g2', 'g3', 'g4', 'g5', 'g6']),
    );

    expect(action.payload).toBeNull();
    const groupReads = getOpLog().filter(e => e.path.startsWith('groups/'));
    expect(groupReads.map(e => e.path)).toEqual([
      'groups/g1',
      'groups/g2',
      'groups/g3',
      'groups/g4',
      'groups/g5',
    ]);
  });

  it('reads nothing for no groups, and rejects with a read error', async () => {
    let action = await makeStore().dispatch(loadBrandingForUser([]));
    expect(action.payload).toBeNull();
    expect(getOpLog()).toEqual([]);

    failNext('get', new Error('offline'), 'groups/g1');
    action = await makeStore().dispatch(loadBrandingForUser(['g1']));
    expect(action.payload).toBe('offline');
  });
});
