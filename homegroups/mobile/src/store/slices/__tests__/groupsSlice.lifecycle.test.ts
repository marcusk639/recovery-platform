/**
 * groupsSlice characterization: the plain reducers and every thunk lifecycle
 * case (status, error, cache). Pinned
 * before the slice was split into modules; must pass unchanged after.
 */
import {
  slice,
  groupsReducer,
  group,
  resetHarness,
  setCurrentUser,
} from './groupsSliceHarness';
import type {GroupsState} from '../groupsSlice';

const NOW = 1_700_000_000_000;
const init = (): GroupsState => groupsReducer(undefined, {type: '@@init'});
const withError = (): GroupsState => ({...init(), error: 'old'});
const act = (type: string, payload?: unknown, requestId = 'r1') => ({
  type,
  payload,
  meta: {requestId},
});

beforeEach(() => {
  resetHarness();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('plain reducers', () => {
  it('starts from the documented initial state', () => {
    expect(init()).toEqual({
      groups: {ids: [], entities: {}},
      memberGroups: [],
      adminGroups: [],
      memberGroupsUserId: null,
      membershipRequests: {},
      membershipMutations: {},
      nearbyGroups: [],
      searchResults: [],
      status: 'idle',
      error: null,
      lastFetched: {},
    });
  });

  it('clearError clears only the error', () => {
    const state = {...withError(), status: 'failed' as const};
    expect(groupsReducer(state, slice.clearError())).toEqual({
      ...state,
      error: null,
    });
  });

  it('clearSearchResults empties only the search results', () => {
    const state = {...init(), searchResults: [group('g1')], error: 'old'};
    expect(groupsReducer(state, slice.clearSearchResults())).toEqual({
      ...state,
      searchResults: [],
    });
  });
});

const LOADING = [
  'groups/fetchGroupById',
  'groups/updateGroup',
  'groups/updatePaymentLinks',
  'groups/leaveGroup',
  'groups/searchByLocation',
  'groups/search',
  'groups/requestGroupAdminAccess',
  'groups/completeDonation',
];

describe('pending', () => {
  it.each(LOADING)('%s/pending sets loading and nothing else', prefix => {
    const state = withError();
    expect(groupsReducer(state, act(`${prefix}/pending`))).toEqual({
      ...state,
      status: 'loading',
    });
  });

  it('fetchUserGroups/pending tracks the read for the signed-in uid', () => {
    const next = groupsReducer(
      withError(),
      act('groups/fetchUserGroups/pending'),
    );
    expect(next.status).toBe('loading');
    expect(next.membershipRequests).toEqual({r1: 'u1'});
    expect(next.error).toBe('old');
  });

  it.each(['groups/create', 'groups/joinGroup'])(
    '%s/pending tracks the mutation, or null when signed out',
    prefix => {
      setCurrentUser(null);
      const next = groupsReducer(init(), act(`${prefix}/pending`));
      expect(next.membershipMutations).toEqual({r1: null});
      expect(next.membershipRequests).toEqual({});
      expect(next.status).toBe('loading');
    },
  );

  it('refreshGroupById has no pending or rejected case', () => {
    const state = withError();
    expect(groupsReducer(state, act('groups/refreshGroupById/pending'))).toBe(
      state,
    );
    expect(
      groupsReducer(state, act('groups/refreshGroupById/rejected', 'x')),
    ).toBe(state);
  });
});

describe('rejected', () => {
  it.each([
    ['groups/fetchUserGroups', 'Failed to fetch user groups'],
    ['groups/fetchGroupById', 'Failed to fetch group'],
    ['groups/create', 'Failed to create group'],
    ['groups/updateGroup', 'Failed to update group'],
    ['groups/updatePaymentLinks', 'Failed to update payment links'],
    ['groups/joinGroup', 'Failed to join group'],
    ['groups/leaveGroup', 'Failed to leave group'],
    ['groups/searchByLocation', 'Failed to search nearby groups'],
    ['groups/search', 'Failed to search groups'],
    ['groups/completeDonation', 'Failed to complete donation'],
  ])('%s/rejected fails with the payload, else "%s"', (prefix, fallback) => {
    const withPayload = groupsReducer(
      init(),
      act(`${prefix}/rejected`, 'boom'),
    );
    expect(withPayload.status).toBe('failed');
    expect(withPayload.error).toBe('boom');
    const without = groupsReducer(init(), act(`${prefix}/rejected`));
    expect(without.error).toBe(fallback);
  });

  it.each(['groups/fetchUserGroups', 'groups/create', 'groups/joinGroup'])(
    '%s/rejected drops its tracked request',
    prefix => {
      const state = {
        ...init(),
        membershipRequests: {r1: 'u1', r2: 'u1'},
        membershipMutations: {r1: 'u1', r2: 'u1'},
      };
      const next = groupsReducer(state, act(`${prefix}/rejected`));
      const map =
        prefix === 'groups/fetchUserGroups'
          ? next.membershipRequests
          : next.membershipMutations;
      expect(map).toEqual({r2: 'u1'});
    },
  );

  it('requestGroupAdminAccess/rejected succeeds quietly, keeping the error', () => {
    const next = groupsReducer(
      {...withError(), status: 'loading'},
      act('groups/requestGroupAdminAccess/rejected', {code: 'x', message: 'm'}),
    );
    expect(next).toEqual({...withError(), status: 'succeeded'});
  });
});

describe('fulfilled with a single group', () => {
  const g = group('g1', {name: 'Hope'});
  const cached = (state: GroupsState) => ({
    entity: state.groups.entities.g1,
    lastFetched: state.lastFetched.g1,
    status: state.status,
    error: state.error,
  });

  it.each([
    'groups/fetchGroupById',
    'groups/updateGroup',
    'groups/updatePaymentLinks',
    'groups/requestGroupAdminAccess',
    'groups/completeDonation',
  ])('%s/fulfilled caches the group and stamps it', prefix => {
    const next = groupsReducer(withError(), act(`${prefix}/fulfilled`, g));
    expect(cached(next)).toEqual({
      entity: g,
      lastFetched: NOW,
      status: 'succeeded',
      error: null,
    });
    expect(next.memberGroups).toEqual([]);
  });

  it('refreshGroupById/fulfilled caches and stamps but keeps status and error', () => {
    const next = groupsReducer(
      withError(),
      act('groups/refreshGroupById/fulfilled', g),
    );
    expect(cached(next)).toEqual({
      entity: g,
      lastFetched: NOW,
      status: 'idle',
      error: 'old',
    });
  });

  it.each([
    'groups/fetchGroupById',
    'groups/requestGroupAdminAccess',
    'groups/completeDonation',
  ])('%s/fulfilled with no group only succeeds', prefix => {
    const next = groupsReducer(withError(), act(`${prefix}/fulfilled`, null));
    expect(next).toEqual({...init(), status: 'succeeded'});
  });

  it('requestGroupAdminAccess/fulfilled skips a group with no id', () => {
    const next = groupsReducer(
      init(),
      act('groups/requestGroupAdminAccess/fulfilled', {name: 'x'}),
    );
    expect(next.groups.ids).toEqual([]);
    expect(next.lastFetched).toEqual({});
  });
});

describe('fulfilled with a group list', () => {
  const list = [
    group('g2', {name: 'B'}),
    {name: 'no id'},
    group('g1', {name: 'A'}),
  ];

  it('search stores the results and caches groups with an id, unstamped', () => {
    const next = groupsReducer(
      withError(),
      act('groups/search/fulfilled', list),
    );
    expect(next.searchResults).toEqual(list);
    expect(next.groups.ids).toEqual(['g1', 'g2']);
    expect(next.lastFetched).toEqual({});
    expect(next.nearbyGroups).toEqual([]);
    expect(next.status).toBe('succeeded');
    expect(next.error).toBeNull();
  });

  it('searchByLocation stores nearby groups and caches them, unstamped', () => {
    const next = groupsReducer(
      withError(),
      act('groups/searchByLocation/fulfilled', list),
    );
    expect(next.nearbyGroups).toEqual(list);
    expect(next.searchResults).toEqual([]);
    expect(next.groups.ids).toEqual(['g1', 'g2']);
    expect(next.lastFetched).toEqual({});
    expect(next.error).toBeNull();
  });
});
