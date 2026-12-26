import type {ActionReducerMapBuilder} from '@reduxjs/toolkit';
import type {HomeGroup} from '../../../types';
import {setUser} from '../authSlice';
import {
  groupsAdapter,
  isCurrentUsersMutation,
  signedInUid,
} from './groupsState';
import type {GroupsState} from './groupsState';
import {fetchUserGroups} from './fetchThunks';
import {createGroup, joinGroup, leaveGroup} from './membershipThunks';

/**
 * Lifecycle cases that define the membership list (createSlice
 * extraReducers): the membership read, the user switch, create, join, leave.
 */
export const addMembershipReducers = (
  builder: ActionReducerMapBuilder<GroupsState>,
) => {
  builder
    // Fetch user groups
    .addCase(fetchUserGroups.pending, (state, action) => {
      state.status = 'loading';
      state.membershipRequests[action.meta.requestId] = signedInUid();
    })
    .addCase(fetchUserGroups.fulfilled, (state, action) => {
      state.status = 'succeeded';

      const {groups, userId} = action.payload;
      const issuedForUid = state.membershipRequests[action.meta.requestId];
      const stillTracked = action.meta.requestId in state.membershipRequests;
      delete state.membershipRequests[action.meta.requestId];

      // A membership read may only define the groups list while it is still
      // the current answer: it must not have been invalidated since it was
      // issued (user switch, or the user changing their own membership), and
      // the uid it was read for must still be the signed-in one. Anything
      // else describes someone else's membership, or a past state of this
      // user's, and is dropped rather than rendered.
      if (
        !stillTracked ||
        issuedForUid !== userId ||
        userId !== signedInUid()
      ) {
        state.error = null;
        return;
      }

      // Add/update groups in the items dictionary
      groups.forEach((group: HomeGroup) => {
        if (group.id) {
          groupsAdapter.upsertOne(state.groups, group);
          state.lastFetched[group.id] = Date.now();
        }
      });

      // Update member and admin groups lists
      state.memberGroups = groups.map((group: HomeGroup) => group.id!);
      state.adminGroups = groups
        .filter((group: HomeGroup) => group.admins.includes(userId))
        .map((group: HomeGroup) => group.id!);
      state.memberGroupsUserId = userId;

      state.error = null;
    })
    .addCase(fetchUserGroups.rejected, (state, action) => {
      state.status = 'failed';
      delete state.membershipRequests[action.meta.requestId];
      state.error = (action.payload as string) || 'Failed to fetch user groups';
    })

    // The authenticated user changed. Membership read for the previous uid is
    // not this user's, so it is cleared before anything can render it, and
    // reads issued for anyone else are abandoned.
    .addCase(setUser, (state, action) => {
      const uid = action.payload?.uid ?? null;

      if (uid !== state.memberGroupsUserId) {
        state.memberGroups = [];
        state.adminGroups = [];
        state.memberGroupsUserId = null;
      }

      Object.keys(state.membershipMutations).forEach(requestId => {
        if (state.membershipMutations[requestId] !== uid) {
          delete state.membershipMutations[requestId];
        }
      });

      Object.keys(state.membershipRequests).forEach(requestId => {
        if (state.membershipRequests[requestId] !== uid) {
          delete state.membershipRequests[requestId];
        }
      });
    })

    // Create group
    .addCase(createGroup.pending, (state, action) => {
      state.membershipMutations[action.meta.requestId] = signedInUid();
      state.status = 'loading';
    })
    .addCase(createGroup.fulfilled, (state, action) => {
      state.status = 'succeeded';
      const group = action.payload;
      groupsAdapter.upsertOne(state.groups, group);

      // Caching the entity is always safe; adding it to the membership list
      // is not. A create issued by the previous user can resolve after the
      // switch, at which point `??` leaves the new user's tag in place while
      // the group is pushed into their list. Gate it on the same request
      // tracking fetchUserGroups uses: setUser prunes entries issued for
      // anyone else, so an abandoned request is no longer tracked here.
      if (isCurrentUsersMutation(state, action.meta.requestId)) {
        if (!state.memberGroups.includes(group.id!)) {
          state.memberGroups.push(group.id!);
        }
        state.memberGroupsUserId = state.memberGroupsUserId ?? signedInUid();
        state.membershipRequests = {};
      }

      state.error = null;
    })
    .addCase(createGroup.rejected, (state, action) => {
      state.status = 'failed';
      delete state.membershipMutations[action.meta.requestId];
      state.error = (action.payload as string) || 'Failed to create group';
    })

    // Join group
    .addCase(joinGroup.pending, (state, action) => {
      state.membershipMutations[action.meta.requestId] = signedInUid();
      state.status = 'loading';
    })
    .addCase(joinGroup.fulfilled, (state, action) => {
      state.status = 'succeeded';

      // Consume the tracked request before anything can short-circuit: the
      // thunk returns GroupModel.getById(), typed HomeGroup | null, so a
      // read-after-write miss resolves here with no payload and would
      // otherwise strand the entry for the rest of the session.
      const isOwnJoin = isCurrentUsersMutation(state, action.meta.requestId);

      if (action.payload) {
        // Update the group
        groupsAdapter.upsertOne(state.groups, action.payload);
        state.lastFetched[action.payload.id!] = Date.now();

        // Caching the entity is always safe; adding it to the membership
        // list is not — see the note on createGroup.fulfilled.
        if (isOwnJoin) {
          if (!state.memberGroups.includes(action.payload.id!)) {
            state.memberGroups.push(action.payload.id!);
          }
          state.memberGroupsUserId = state.memberGroupsUserId ?? signedInUid();
          state.membershipRequests = {};
        }
      }

      state.error = null;
    })
    .addCase(joinGroup.rejected, (state, action) => {
      state.status = 'failed';
      delete state.membershipMutations[action.meta.requestId];
      state.error = (action.payload as string) || 'Failed to join group';
    })

    // Leave group
    .addCase(leaveGroup.pending, state => {
      state.status = 'loading';
    })
    .addCase(leaveGroup.fulfilled, (state, action) => {
      state.status = 'succeeded';

      // Remove from member and admin groups
      state.memberGroups = state.memberGroups.filter(
        id => id !== action.payload,
      );
      state.adminGroups = state.adminGroups.filter(id => id !== action.payload);
      // Any read already in flight was issued before the user left and would
      // resurrect the group, so it is no longer an answer we can use.
      //
      // In-flight *mutations* are deliberately left alone. Clearing them too
      // would discard a join of an unrelated group that happened to be in
      // flight while this one was left. A join that resolves after a leave
      // did succeed server-side for a different group, and mutations are
      // uid-gated anyway, so nothing here can cross users.
      state.membershipRequests = {};

      state.error = null;
    })
    .addCase(leaveGroup.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to leave group';
    });
};
