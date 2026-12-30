/**
 * groupsSlice characterization: the module's public surface (export names,
 * thunk and action type strings) and its selectors. Pinned before the slice
 * was split into modules; must pass unchanged after.
 */
import {slice, groupsReducer, group, resetHarness} from './groupsSliceHarness';
import type {RootState} from '../../types';

beforeEach(() => {
  resetHarness();
});

describe('module surface', () => {
  it('exports exactly the current names', () => {
    expect(Object.keys(slice).sort()).toEqual(
      [
        'clearError',
        'clearSearchResults',
        'completeDonation',
        'createGroup',
        'default',
        'fetchGroupById',
        'fetchUserGroups',
        'joinGroup',
        'leaveGroup',
        'refreshGroupById',
        'requestGroupAdminAccess',
        'searchGroups',
        'searchGroupsByLocation',
        'selectAdminGroupIds',
        'selectAdminGroups',
        'selectAllGroups',
        'selectGroupById',
        'selectGroupsError',
        'selectGroupsStatus',
        'selectIsGroupAdmin',
        'selectIsGroupMember',
        'selectMemberGroupIds',
        'selectMemberGroups',
        'selectNearbyGroups',
        'selectSearchResults',
        'selectUserGroups',
        'updateGroup',
        'updateGroupPaymentLinks',
      ].sort(),
    );
  });

  it('keeps every thunk type prefix', () => {
    expect([
      slice.fetchUserGroups.typePrefix,
      slice.fetchGroupById.typePrefix,
      slice.refreshGroupById.typePrefix,
      slice.createGroup.typePrefix,
      slice.completeDonation.typePrefix,
      slice.updateGroup.typePrefix,
      slice.updateGroupPaymentLinks.typePrefix,
      slice.joinGroup.typePrefix,
      slice.leaveGroup.typePrefix,
      slice.searchGroups.typePrefix,
      slice.searchGroupsByLocation.typePrefix,
      slice.requestGroupAdminAccess.typePrefix,
    ]).toEqual([
      'groups/fetchUserGroups',
      'groups/fetchGroupById',
      'groups/refreshGroupById',
      'groups/create',
      'groups/completeDonation',
      'groups/updateGroup',
      'groups/updatePaymentLinks',
      'groups/joinGroup',
      'groups/leaveGroup',
      'groups/search',
      'groups/searchByLocation',
      'groups/requestGroupAdminAccess',
    ]);
    expect(slice.clearError.type).toBe('groups/clearError');
    expect(slice.clearSearchResults.type).toBe('groups/clearSearchResults');
  });
});

describe('selectors', () => {
  const g1 = group('g1', {name: 'Beta'});
  const g2 = group('g2', {name: 'Alpha'});
  const base = groupsReducer(undefined, {
    type: 'groups/search/fulfilled',
    payload: [g1, g2],
  });
  const groups = {
    ...base,
    memberGroups: ['g1', 'missing'],
    adminGroups: ['g2', 'missing'],
    memberGroupsUserId: 'u1',
    nearbyGroups: [g2],
    status: 'failed' as const,
    error: 'e',
  };
  const root = (uid: string | null) =>
    ({groups, auth: {user: uid ? {uid} : null}} as unknown as RootState);
  const state = root('u1');

  it('read the cache sorted by name (user groups: insertion order), and by id', () => {
    expect(slice.selectAllGroups(state)).toEqual([g2, g1]);
    expect(slice.selectUserGroups(state)).toEqual([g1, g2]);
    expect(slice.selectGroupById(state, 'g1')).toEqual(g1);
    expect(slice.selectGroupById(state, 'nope')).toBeUndefined();
  });

  it('read the raw lists and flags', () => {
    expect(slice.selectMemberGroupIds(state)).toBe(groups.memberGroups);
    expect(slice.selectAdminGroupIds(state)).toBe(groups.adminGroups);
    expect(slice.selectNearbyGroups(state)).toBe(groups.nearbyGroups);
    expect(slice.selectSearchResults(state)).toBe(groups.searchResults);
    expect(slice.selectGroupsStatus(state)).toBe('failed');
    expect(slice.selectGroupsError(state)).toBe('e');
    expect(slice.selectIsGroupMember(state, 'g1')).toBe(true);
    expect(slice.selectIsGroupMember(state, 'g2')).toBe(false);
    expect(slice.selectIsGroupAdmin(state, 'g2')).toBe(true);
    expect(slice.selectIsGroupAdmin(state, 'g1')).toBe(false);
  });

  it('list member groups only for the uid they were loaded for', () => {
    expect(slice.selectMemberGroups(state)).toEqual([g1]);
    expect(slice.selectMemberGroups(root('u2'))).toEqual([]);
    expect(slice.selectMemberGroups(root(null))).toEqual([]);
  });

  it('list admin groups, dropping ids not in the cache', () => {
    expect(slice.selectAdminGroups(state)).toEqual([g2]);
    expect(slice.selectAdminGroups(root(null))).toEqual([g2]);
  });

  it('memoise the derived lists', () => {
    expect(slice.selectMemberGroups(state)).toBe(
      slice.selectMemberGroups(state),
    );
    expect(slice.selectAdminGroups(state)).toBe(slice.selectAdminGroups(state));
    expect(slice.selectUserGroups(state)).toBe(slice.selectUserGroups(state));
  });
});
