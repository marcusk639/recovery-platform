/**
 * Changes to one group: details, payment links, a completed donation, and
 * the paid admin grant (callable).
 */
import {createAsyncThunk} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import type {HomeGroup, PaymentLinks} from '../../../types';
import {GroupModel} from '../../../models/GroupModel';
import {trackActivity} from '../../../services/activityTracker';
import {logger} from '../../../utils/logger';

// A card donation the app saw succeed. The Stripe webhook credits the
// treasury; this only refreshes the group. amount and donationId identify the
// payment in the action for logs and tests; nothing is written from them.
export const completeDonation = createAsyncThunk(
  'groups/completeDonation',
  async (
    {groupId}: {groupId: string; amount: number; donationId: string},
    {rejectWithValue},
  ) => {
    try {
      const updatedGroup = await GroupModel.completeDonation(groupId);
      return updatedGroup;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to complete donation');
    }
  },
);

export const updateGroup = createAsyncThunk(
  'groups/updateGroup',
  async (
    {groupId, groupData}: {groupId: string; groupData: Partial<HomeGroup>},
    {rejectWithValue},
  ) => {
    try {
      const updatedGroup = await GroupModel.update(groupId, groupData);

      // Track group admin action for inactivity detection
      const currentUser = getAuth().currentUser;
      if (currentUser) {
        trackActivity(currentUser.uid, 'group_action', groupId);
      }

      return updatedGroup;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to update group');
    }
  },
);

// Update group payment links (simple donation setup)
export const updateGroupPaymentLinks = createAsyncThunk(
  'groups/updatePaymentLinks',
  async (
    {groupId, paymentLinks}: {groupId: string; paymentLinks: PaymentLinks},
    {rejectWithValue},
  ) => {
    try {
      const updatedGroup = await GroupModel.update(groupId, {paymentLinks});

      // Track admin action
      const currentUser = getAuth().currentUser;
      if (currentUser) {
        trackActivity(currentUser.uid, 'group_action', groupId);
      }

      return updatedGroup;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to update payment links');
    }
  },
);

/** Why requestGroupAdminAccess failed: the callable's code and message. */
export type AdminGrantFailure = {code: string | undefined; message: string};
const GRANT_FAILED = 'Failed to request admin access with subscription.';

// Add the requestGroupAdminAccess thunk
export const requestGroupAdminAccess = createAsyncThunk(
  'groups/requestGroupAdminAccess',
  async (
    {
      groupId,
      userId,
      message,
      paymentMethodId,
      subscriptionId,
    }: {
      groupId: string;
      userId: string;
      message?: string;
      paymentMethodId?: string; // For in-app payment (Android)
      subscriptionId?: string; // For web-based payment (iOS)
    },
    {rejectWithValue},
  ) => {
    try {
      const requestAdminAccessWithSubscriptionCallable = httpsCallable<
        unknown,
        {success: boolean; group: HomeGroup}
      >(getFunctions(), 'requestAdminAccessWithSubscription');
      const response = await requestAdminAccessWithSubscriptionCallable({
        groupId,
        message,
        paymentMethodId,
        subscriptionId,
        userId,
      });

      const {success, group} = response.data;

      if (!success || !group) {
        return rejectWithValue({
          code: undefined,
          message: GRANT_FAILED,
        } as AdminGrantFailure);
      }
      return group;
    } catch (error: any) {
      logger.error('Error requesting admin access with subscription', error);
      return rejectWithValue({
        code: typeof error?.code === 'string' ? error.code : undefined,
        message: error?.message || GRANT_FAILED,
      } as AdminGrantFailure);
    }
  },
);
