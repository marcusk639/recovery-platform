/**
 * Groups slice: cached groups, the signed-in user's membership lists, search
 * results and nearby groups. Thunks, lifecycle reducers and selectors live in
 * ./groups/; this file assembles the slice and is the only public entry point,
 * so every importer keeps using '../store/slices/groupsSlice'.
 */
import {createSlice} from '@reduxjs/toolkit';
import {initialState} from './groups/groupsState';
import {addMembershipReducers} from './groups/membershipReducers';
import {addGroupReducers} from './groups/groupReducers';

export type {GroupsState} from './groups/groupsState';
export type {AdminGrantFailure} from './groups/groupUpdateThunks';
export {
  fetchUserGroups,
  fetchGroupById,
  refreshGroupById,
} from './groups/fetchThunks';
export {createGroup, joinGroup, leaveGroup} from './groups/membershipThunks';
export {
  completeDonation,
  updateGroup,
  updateGroupPaymentLinks,
  requestGroupAdminAccess,
} from './groups/groupUpdateThunks';
export {searchGroups, searchGroupsByLocation} from './groups/searchThunks';
export {
  selectAllGroups,
  selectMemberGroupIds,
  selectAdminGroupIds,
  selectGroupById,
  selectNearbyGroups,
  selectSearchResults,
  selectMemberGroups,
  selectAdminGroups,
  selectUserGroups,
  selectIsGroupMember,
  selectIsGroupAdmin,
  selectGroupsStatus,
  selectGroupsError,
} from './groups/selectors';

// Create the slice
const groupsSlice = createSlice({
  name: 'groups',
  initialState,
  reducers: {
    clearError: state => {
      state.error = null;
    },
    clearSearchResults: state => {
      state.searchResults = [];
    },
  },
  extraReducers: builder => {
    addMembershipReducers(builder);
    addGroupReducers(builder);
  },
});

// Export actions and reducer
export const {clearError, clearSearchResults} = groupsSlice.actions;

export default groupsSlice.reducer;
