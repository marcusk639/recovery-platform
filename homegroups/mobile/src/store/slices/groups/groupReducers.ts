import type {ActionReducerMapBuilder} from '@reduxjs/toolkit';
import type {HomeGroup} from '../../../types';
import {groupsAdapter} from './groupsState';
import type {GroupsState} from './groupsState';
import {fetchGroupById, refreshGroupById} from './fetchThunks';
import {
  completeDonation,
  requestGroupAdminAccess,
  updateGroup,
  updateGroupPaymentLinks,
} from './groupUpdateThunks';
import {searchGroups, searchGroupsByLocation} from './searchThunks';

/**
 * Lifecycle cases that only cache groups (createSlice extraReducers): reads by
 * id, updates, searches, the admin grant and donations.
 */
export const addGroupReducers = (
  builder: ActionReducerMapBuilder<GroupsState>,
) => {
  builder
    // Fetch group by id
    .addCase(fetchGroupById.pending, state => {
      state.status = 'loading';
    })
    .addCase(fetchGroupById.fulfilled, (state, action) => {
      state.status = 'succeeded';

      // Add/update the group in the items dictionary
      if (action.payload) {
        groupsAdapter.upsertOne(state.groups, action.payload);
        state.lastFetched[action.payload.id!] = Date.now();
      }

      state.error = null;
    })
    .addCase(refreshGroupById.fulfilled, (state, action) => {
      groupsAdapter.upsertOne(state.groups, action.payload);
      state.lastFetched[action.payload.id!] = Date.now();
    })
    .addCase(fetchGroupById.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to fetch group';
    })

    // Update group
    .addCase(updateGroup.pending, state => {
      state.status = 'loading';
    })
    .addCase(updateGroup.fulfilled, (state, action) => {
      state.status = 'succeeded';

      // Update the group
      groupsAdapter.upsertOne(state.groups, action.payload);
      state.lastFetched[action.payload.id!] = Date.now();

      state.error = null;
    })
    .addCase(updateGroup.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to update group';
    })

    // Update payment links
    .addCase(updateGroupPaymentLinks.pending, state => {
      state.status = 'loading';
    })
    .addCase(updateGroupPaymentLinks.fulfilled, (state, action) => {
      state.status = 'succeeded';
      groupsAdapter.upsertOne(state.groups, action.payload);
      state.lastFetched[action.payload.id!] = Date.now();
      state.error = null;
    })
    .addCase(updateGroupPaymentLinks.rejected, (state, action) => {
      state.status = 'failed';
      state.error =
        (action.payload as string) || 'Failed to update payment links';
    })

    // Search groups by location
    .addCase(searchGroupsByLocation.pending, state => {
      state.status = 'loading';
    })
    .addCase(searchGroupsByLocation.fulfilled, (state, action) => {
      state.status = 'succeeded';
      state.nearbyGroups = action.payload;

      // Also add groups to items dictionary
      action.payload.forEach((group: HomeGroup) => {
        if (group.id) {
          groupsAdapter.upsertOne(state.groups, group);
        }
      });

      state.error = null;
    })
    .addCase(searchGroupsByLocation.rejected, (state, action) => {
      state.status = 'failed';
      state.error =
        (action.payload as string) || 'Failed to search nearby groups';
    })

    // Search groups
    .addCase(searchGroups.pending, state => {
      state.status = 'loading';
    })
    .addCase(searchGroups.fulfilled, (state, action) => {
      state.status = 'succeeded';
      state.searchResults = action.payload;

      // Also add groups to items dictionary
      action.payload.forEach((group: HomeGroup) => {
        if (group.id) {
          groupsAdapter.upsertOne(state.groups, group);
        }
      });

      state.error = null;
    })
    .addCase(searchGroups.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to search groups';
    })

    // Request group admin access
    .addCase(requestGroupAdminAccess.pending, state => {
      state.status = 'loading';
    })
    .addCase(requestGroupAdminAccess.fulfilled, (state, action) => {
      state.status = 'succeeded';

      // Update the group in the items dictionary
      if (action.payload && action.payload.id) {
        groupsAdapter.upsertOne(state.groups, action.payload);
        state.lastFetched[action.payload.id] = Date.now();
      }

      state.error = null;
    })
    // The claim flow reports a failed grant itself (and may recover it), so
    // this sets no global error: GroupListScreen alerts on any error.
    .addCase(requestGroupAdminAccess.rejected, state => {
      state.status = 'succeeded';
    })

    // Complete donation
    .addCase(completeDonation.pending, state => {
      state.status = 'loading';
    })
    .addCase(completeDonation.fulfilled, (state, action) => {
      state.status = 'succeeded';

      if (action.payload) {
        groupsAdapter.upsertOne(state.groups, action.payload);
        state.lastFetched[action.payload.id!] = Date.now();
      }

      state.error = null;
    })
    .addCase(completeDonation.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to complete donation';
    });
};
