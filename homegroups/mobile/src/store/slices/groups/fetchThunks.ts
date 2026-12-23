/** Group reads: the signed-in user's groups and single groups by id. */
import {createAsyncThunk} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import type {RootState} from '../../types';
import {GroupModel} from '../../../models/GroupModel';
import {isDataStale} from './groupsState';

export const fetchUserGroups = createAsyncThunk(
  'groups/fetchUserGroups',
  async (_, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return rejectWithValue('User not authenticated');
      }

      const userGroups = await GroupModel.getUserGroups(currentUser.uid);
      return {groups: userGroups, userId: currentUser.uid};
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to fetch user groups');
    }
  },
  {
    // Only fetch if data is stale or empty
    condition: (_, {getState}) => {
      const state = getState() as RootState;
      const {status, lastFetched, memberGroups} = state.groups;

      // If already loading, don't fetch again
      if (status === 'loading') return false;

      // Always fetch if we have no groups loaded
      if (memberGroups.length === 0) return true;

      // Check if any of the user's existing groups data is stale
      const isAnyGroupStale = memberGroups.some(groupId =>
        isDataStale(lastFetched[groupId]),
      );

      return isAnyGroupStale;
    },
  },
);

export const fetchGroupById = createAsyncThunk(
  'groups/fetchGroupById',
  async (groupId: string, {rejectWithValue}) => {
    try {
      const group = await GroupModel.getById(groupId);
      if (!group) {
        return rejectWithValue('Group not found');
      }
      return group;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to fetch group');
    }
  },
  {
    // Only fetch if data is stale
    condition: (groupId, {getState}) => {
      const state = getState() as RootState;
      const lastFetchTime = state.groups.lastFetched[groupId];

      return isDataStale(lastFetchTime);
    },
  },
);

/**
 * Re-reads a group even when the cached copy is fresh (fetchGroupById skips
 * fresh groups), e.g. to see a grant made by another client.
 */
export const refreshGroupById = createAsyncThunk(
  'groups/refreshGroupById',
  async (groupId: string, {rejectWithValue}) => {
    try {
      const group = await GroupModel.getById(groupId);
      if (!group) {
        return rejectWithValue('Group not found');
      }
      return group;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to fetch group');
    }
  },
);
