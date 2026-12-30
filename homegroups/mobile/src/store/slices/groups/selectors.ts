import {createSelector} from '@reduxjs/toolkit';
import type {RootState} from '../../types';
import type {HomeGroup} from '../../../types';
import {groupsAdapter} from './groupsState';
import type {GroupEntity} from './groupsState';

// Simple selectors that don't need memoization
export const selectAllGroups = (state: RootState) =>
  groupsAdapter.getSelectors().selectAll(state.groups.groups);

export const selectMemberGroupIds = (state: RootState) =>
  state.groups.memberGroups;

export const selectAdminGroupIds = (state: RootState) =>
  state.groups.adminGroups;

export const selectGroupById = (state: RootState, groupId: string) =>
  groupsAdapter.getSelectors().selectById(state.groups.groups, groupId);

export const selectNearbyGroups = (state: RootState) =>
  state.groups.nearbyGroups;

export const selectSearchResults = (state: RootState): HomeGroup[] =>
  state.groups.searchResults;

const selectMemberGroupsUserId = (state: RootState) =>
  state.groups.memberGroupsUserId;

const selectSignedInUid = (state: RootState) => state.auth.user?.uid ?? null;

/**
 * The groups list. A group may appear here only if the membership read that put
 * it in `memberGroups` was loaded for the uid that is signed in now, so the
 * list can never disclose another session's groups — not even for one frame.
 */
export const selectMemberGroups = createSelector(
  [
    selectAllGroups,
    selectMemberGroupIds,
    selectMemberGroupsUserId,
    selectSignedInUid,
  ],
  (allGroups, memberIds, memberGroupsUserId, signedIn) => {
    if (!signedIn || memberGroupsUserId !== signedIn) {
      return [];
    }
    return memberIds
      .map(id => allGroups.find(group => group.id === id))
      .filter((group): group is GroupEntity => group !== undefined);
  },
);

export const selectAdminGroups = createSelector(
  [selectAllGroups, selectAdminGroupIds],
  (allGroups, adminIds) => {
    return adminIds
      .map(id => allGroups.find(group => group.id === id))
      .filter(Boolean);
  },
);

export const selectUserGroups = createSelector(
  [(state: RootState) => state.groups.groups.entities],
  entities =>
    Object.values(entities).filter(
      (group): group is GroupEntity => group !== undefined,
    ),
);

export const selectIsGroupMember = (state: RootState, groupId: string) =>
  state.groups.memberGroups.includes(groupId);

export const selectIsGroupAdmin = (state: RootState, groupId: string) =>
  state.groups.adminGroups.includes(groupId);

// Simple selectors that don't need memoization
export const selectGroupsStatus = (state: RootState) => state.groups.status;
export const selectGroupsError = (state: RootState) => state.groups.error;
