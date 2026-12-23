/**
 * Membership changes: create a group (callable), join and leave. Each syncs
 * or relies on the server for claims; the reducers gate the membership list.
 */
import {createAsyncThunk} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import type {HomeGroup, Meeting} from '../../../types';
import {GroupModel} from '../../../models/GroupModel';
import {syncUserClaims} from '../../../services/firebase/auth';
import {logger} from '../../../utils/logger';

type CreateGroupArgs = {
  groupData: Partial<HomeGroup>;
  meetings: Meeting[];
  paymentMethodId: string;
  /** Same for every retry of one attempt; the server dedupes on it. */
  attemptId?: string;
  /** replayed: the server returned a group an earlier try created. */
  onSuccess?: (group: HomeGroup, info: {replayed: boolean}) => void;
};

export const createGroup = createAsyncThunk<
  HomeGroup,
  CreateGroupArgs,
  // The payload stays the message the UI shows; the callable's error code
  // (e.g. 'already-exists') rides on the rejected action's meta.
  {rejectValue: string; rejectedMeta: {code?: string}}
>(
  'groups/create',
  async (
    {groupData, meetings, paymentMethodId, attemptId, onSuccess},
    {rejectWithValue},
  ) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return rejectWithValue('No authenticated user', {});
      }

      const createGroupWithSubscriptionCallable = httpsCallable<
        unknown,
        {success: boolean; group: HomeGroup; replayed?: boolean}
      >(getFunctions(), 'createGroupWithSubscription');
      const response = await createGroupWithSubscriptionCallable({
        groupData,
        meetings,
        paymentMethodId,
        ...(attemptId ? {attemptId} : {}),
      });

      const {success, group, replayed} = response.data;

      if (!success || !group) {
        return rejectWithValue('Failed to create group with subscription.', {});
      }

      // Call onSuccess callback if provided
      if (onSuccess && typeof onSuccess === 'function') {
        onSuccess(group, {replayed: replayed === true});
      }

      return group;
    } catch (error: any) {
      logger.error('Error creating group with subscription', error);
      return rejectWithValue(
        error.message || 'Failed to create group with subscription.',
        {code: typeof error?.code === 'string' ? error.code : undefined},
      );
    }
  },
);

export const joinGroup = createAsyncThunk(
  'groups/joinGroup',
  async (groupId: string, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return rejectWithValue('User not authenticated');
      }

      await GroupModel.addMember(groupId, currentUser.uid);

      try {
        // Sync claims via Cloud Function and refresh token
        await syncUserClaims();
        logger.debug('Claims synced after joining group');
      } catch (claimsError) {
        // Log but don't fail - claims will eventually sync
        logger.warn('Failed to sync claims after joining group', claimsError);
      }

      // Fetch updated group data
      const updatedGroup = await GroupModel.getById(groupId);
      return updatedGroup;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to join group');
    }
  },
);

export const leaveGroup = createAsyncThunk(
  'groups/leaveGroup',
  async (groupId: string, {rejectWithValue}) => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return rejectWithValue('User not authenticated');
      }

      await GroupModel.removeMember(groupId, currentUser.uid);

      try {
        // Sync claims via Cloud Function and refresh token
        await syncUserClaims();
        logger.debug('Claims synced after leaving group');
      } catch (claimsError) {
        // Log but don't fail - claims will eventually sync
        logger.warn('Failed to sync claims after leaving group', claimsError);
      }

      return groupId;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to leave group');
    }
  },
);
