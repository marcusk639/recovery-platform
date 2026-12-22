import {createAsyncThunk} from '@reduxjs/toolkit';
import type {RootState} from '../../types';
import {UserModel} from '../../../models/UserModel';
import {MemberModel} from '../../../models/MemberModel';
import type {User, NotificationSettings} from '../../../types';
import type {SponsorSettings} from '../../../types/sponsorship';
import {logger} from '../../../utils/logger';
import type {UserData} from './authState';
import {mapUserToSliceData} from './mapUserToSliceData';

export const updateDisplayName = createAsyncThunk<
  {id: string; displayName: string},
  {displayName: string},
  {state: RootState; rejectValue: string}
>(
  'auth/updateDisplayName',
  async ({displayName}, {getState, rejectWithValue}) => {
    const state = getState();
    const currentUser = state.auth.user;
    if (!currentUser) return rejectWithValue('User not logged in');

    try {
      const formattedName = displayName.trim();

      await currentUser.updateProfile({displayName: formattedName});
      await UserModel.update(currentUser.uid, {displayName: formattedName});
      await MemberModel.updateUserAcrossMemberships(currentUser.uid, {
        displayName: formattedName,
      });

      return {id: currentUser.uid, displayName: formattedName};
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to update display name');
    }
  },
);

export const updateSobrietyDate = createAsyncThunk<
  {id: string; sobrietyStartDate: string | null},
  {date: Date | null},
  {state: RootState; rejectValue: string}
>('auth/updateSobrietyDate', async ({date}, {getState, rejectWithValue}) => {
  const state = getState();
  const currentUser = state.auth.user;
  if (!currentUser) return rejectWithValue('User not logged in');

  try {
    const dateISO = date ? date.toISOString() : null;
    await UserModel.update(currentUser.uid, {
      recoveryDate: dateISO || undefined,
    });

    return {id: currentUser.uid, sobrietyStartDate: dateISO};
  } catch (error: any) {
    return rejectWithValue(error.message || 'Failed to update sobriety date');
  }
});

export const updateUserPrivacySettings = createAsyncThunk<
  {
    userData: UserData | null;
  },
  {
    showSobrietyDate: boolean;
    allowDirectMessages: boolean;
    showPhoneNumber: boolean;
  },
  {state: RootState; rejectValue: string}
>(
  'auth/updateUserPrivacySettings',
  async (settings, {getState, rejectWithValue}) => {
    const state = getState();
    const currentUser = state.auth.user;
    if (!currentUser) return rejectWithValue('User not logged in');

    try {
      const userUpdatePayload: Partial<User> = {
        privacySettings: {
          showRecoveryDate: settings.showSobrietyDate,
          allowDirectMessages: settings.allowDirectMessages,
          showPhoneNumber: settings.showPhoneNumber,
        },
      };

      const updatedUser = await UserModel.update(
        currentUser.uid,
        userUpdatePayload,
      );

      const memberUpdates = {
        showSobrietyDate: settings.showSobrietyDate,
        showPhoneNumber: settings.showPhoneNumber,
      };
      await MemberModel.updateUserAcrossMemberships(
        currentUser.uid,
        memberUpdates,
      );

      return {
        userData: mapUserToSliceData(updatedUser),
      };
    } catch (error: any) {
      logger.error('Error updating privacy settings (UserModel)', error);
      return rejectWithValue(
        error.message || 'Failed to update privacy settings',
      );
    }
  },
);

export const updateUserNotificationSettings = createAsyncThunk<
  {
    userData: UserData | null;
  },
  Partial<NotificationSettings>,
  {state: RootState; rejectValue: string}
>(
  'auth/updateNotificationSettings',
  async (
    settings: Partial<NotificationSettings>,
    {getState, rejectWithValue},
  ) => {
    const state = getState();
    const currentUser = state.auth.user;
    if (!currentUser) return rejectWithValue('User not logged in');

    try {
      const userUpdatePayload: Partial<User> = {
        notificationSettings: settings as NotificationSettings,
      };

      const updatedUser = await UserModel.update(
        currentUser.uid,
        userUpdatePayload,
      );

      return {
        userData: mapUserToSliceData(updatedUser),
      };
    } catch (error: any) {
      logger.error('Error updating notification settings (UserModel)', error);
      return rejectWithValue(
        error.message || 'Failed to update notification settings',
      );
    }
  },
);

export const updateUserPhoto = createAsyncThunk<
  {id: string; photoURL: string | null},
  string,
  {state: RootState; rejectValue: string}
>('auth/updateUserPhoto', async (photoUrl, {getState, rejectWithValue}) => {
  const state = getState();
  const currentUser = state.auth.user;
  if (!currentUser) return rejectWithValue('User not logged in');

  try {
    await UserModel.updatePhotoURL(currentUser.uid, photoUrl);
    await MemberModel.updateUserAcrossMemberships(currentUser.uid, {
      photoUrl: photoUrl,
    });

    return {id: currentUser.uid, photoURL: photoUrl};
  } catch (error: any) {
    return rejectWithValue(error.message || 'Failed to update profile photo');
  }
});

export const updateUserPhoneNumber = createAsyncThunk<
  {id: string; phoneNumber: string | null},
  string | null,
  {state: RootState; rejectValue: string}
>(
  'auth/updateUserPhoneNumber',
  async (phoneNumber, {getState, rejectWithValue}) => {
    const state = getState();
    const currentUser = state.auth.user;
    if (!currentUser) return rejectWithValue('User not logged in');

    try {
      await UserModel.update(currentUser.uid, {phoneNumber});
      return {id: currentUser.uid, phoneNumber};
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to update phone number');
    }
  },
);

export const updateFcmToken = createAsyncThunk<
  {id: string; fcmToken: string},
  {userId: string; token: string},
  {rejectValue: string}
>('auth/updateFcmToken', async ({userId, token}, {rejectWithValue}) => {
  try {
    await UserModel.addFcmToken(userId, token);
    return {id: userId, fcmToken: token};
  } catch (error: any) {
    return rejectWithValue(error.message || 'Failed to update FCM token');
  }
});

export const updateSponsorSettings = createAsyncThunk<
  {id: string; sponsorSettings: SponsorSettings},
  SponsorSettings,
  {state: RootState; rejectValue: string}
>(
  'auth/updateSponsorSettings',
  async (settings, {getState, rejectWithValue}) => {
    const state = getState();
    const currentUser = state.auth.user;
    if (!currentUser) return rejectWithValue('User not logged in');

    try {
      await UserModel.update(currentUser.uid, {
        sponsorSettings: settings,
      });
      await MemberModel.updateUserAcrossMemberships(currentUser.uid, {
        sponsorSettings: settings,
      });
      return {id: currentUser.uid, sponsorSettings: settings};
    } catch (error: any) {
      return rejectWithValue(
        error.message || 'Failed to update sponsor settings',
      );
    }
  },
);
