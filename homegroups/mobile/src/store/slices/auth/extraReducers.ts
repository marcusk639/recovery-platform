import type {ActionReducerMapBuilder, PayloadAction} from '@reduxjs/toolkit';
import {logger} from '../../../utils/logger';
import {usersAdapter} from './authState';
import type {
  AuthState,
  UserData,
  UpdateDisplayNamePayload,
  UpdateSobrietyDatePayload,
  UpdateUserPhotoPayload,
  UpdateUserPhoneNumberPayload,
} from './authState';
import {fetchUserData, signIn, signUp, signOut} from './sessionThunks';
import {
  updateDisplayName,
  updateSobrietyDate,
  updateUserPrivacySettings,
  updateUserNotificationSettings,
  updateUserPhoto,
  updateUserPhoneNumber,
  updateFcmToken,
  updateSponsorSettings,
} from './profileThunks';
import {
  checkOnboardingStatus,
  completeOnboarding,
  signUpAndCompleteOnboarding,
} from './onboardingThunks';

/** Thunk lifecycle cases for the auth slice (createSlice extraReducers). */
export const addAuthExtraReducers = (
  builder: ActionReducerMapBuilder<AuthState>,
) => {
  builder
    .addCase(fetchUserData.pending, state => {
      state.status = 'loading';
    })
    .addCase(
      fetchUserData.fulfilled,
      (state, action: PayloadAction<UserData | null>) => {
        state.status = 'succeeded';
        if (action.payload) {
          usersAdapter.upsertOne(state.users, action.payload);
        }
        state.lastFetched = Date.now();
        state.error = null;
      },
    )
    .addCase(fetchUserData.rejected, (state, action) => {
      state.status = 'failed';
      state.error = action.payload as string;
    })

    .addCase(
      updateDisplayName.fulfilled,
      (state, action: PayloadAction<UpdateDisplayNamePayload>) => {
        if (state.users.entities[action.payload.id]) {
          usersAdapter.updateOne(state.users, {
            id: action.payload.id,
            changes: {displayName: action.payload.displayName},
          });
        }
        state.status = 'succeeded';
        state.error = null;
      },
    )
    .addCase(updateDisplayName.rejected, (state, action) => {
      state.error = action.payload as string;
      state.status = 'failed';
    })

    .addCase(
      updateSobrietyDate.fulfilled,
      (state, action: PayloadAction<UpdateSobrietyDatePayload>) => {
        if (state.users.entities[action.payload.id]) {
          usersAdapter.updateOne(state.users, {
            id: action.payload.id,
            changes: {sobrietyStartDate: action.payload.sobrietyStartDate},
          });
        }
        state.status = 'succeeded';
        state.error = null;
      },
    )
    .addCase(updateSobrietyDate.rejected, (state, action) => {
      state.error = action.payload as string;
      state.status = 'failed';
    })

    .addCase(updateUserPrivacySettings.fulfilled, (state, action) => {
      if (action.payload.userData) {
        usersAdapter.upsertOne(state.users, action.payload.userData);
      }
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(updateUserPrivacySettings.rejected, (state, action) => {
      state.error = action.payload as string;
      state.status = 'failed';
    })

    .addCase(updateUserNotificationSettings.fulfilled, (state, action) => {
      if (action.payload.userData) {
        usersAdapter.upsertOne(state.users, action.payload.userData);
      }
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(updateUserNotificationSettings.rejected, (state, action) => {
      state.error = action.payload as string;
      state.status = 'failed';
    })

    .addCase(
      updateUserPhoto.fulfilled,
      (state, action: PayloadAction<UpdateUserPhotoPayload>) => {
        if (state.users.entities[action.payload.id]) {
          usersAdapter.updateOne(state.users, {
            id: action.payload.id,
            changes: {photoURL: action.payload.photoURL},
          });
        }
        state.status = 'succeeded';
        state.error = null;
      },
    )
    .addCase(updateUserPhoto.rejected, (state, action) => {
      state.error =
        (action.payload as string) || 'Failed to update profile photo';
      state.status = 'failed';
    })

    .addCase(signIn.pending, state => {
      state.status = 'loading';
    })
    .addCase(signIn.fulfilled, state => {
      state.status = 'succeeded';
      state.isAuthenticated = true;
      state.error = null;
    })
    .addCase(signIn.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to sign in';
    })

    .addCase(signUp.pending, state => {
      state.status = 'loading';
    })
    .addCase(signUp.fulfilled, state => {
      state.status = 'succeeded';
      state.isAuthenticated = true;
      state.error = null;
    })
    .addCase(signUp.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to sign up';
    })

    .addCase(signOut.pending, state => {
      state.status = 'loading';
    })
    .addCase(signOut.fulfilled, state => {
      state.status = 'succeeded';
      // Reset onboarding state so new users see onboarding flow
      state.onboardingComplete = null;
      state.onboardingData = null;
      state.onboardingRoute = null;
      state.user = null;
      state.isAuthenticated = false;
    })
    .addCase(signOut.rejected, (state, action) => {
      state.status = 'failed';
      state.error = (action.payload as string) || 'Failed to sign out';
    })

    .addCase(updateUserPhoneNumber.pending, state => {
      state.status = 'loading';
    })
    .addCase(
      updateUserPhoneNumber.fulfilled,
      (state, action: PayloadAction<UpdateUserPhoneNumberPayload>) => {
        if (state.users.entities[action.payload.id]) {
          usersAdapter.updateOne(state.users, {
            id: action.payload.id,
            changes: {phoneNumber: action.payload.phoneNumber},
          });
        }
        state.status = 'succeeded';
        state.error = null;
      },
    )
    .addCase(updateUserPhoneNumber.rejected, (state, action) => {
      state.status = 'failed';
      state.error =
        (action.payload as string) || 'Failed to update phone number';
    })

    .addCase(updateFcmToken.fulfilled, (state, action) => {
      if (state.users.entities[action.payload.id]) {
        const currentTokens =
          state.users.entities[action.payload.id].fcmTokens || [];
        if (!currentTokens.includes(action.payload.fcmToken)) {
          state.users.entities[action.payload.id].fcmTokens = [
            ...currentTokens,
            action.payload.fcmToken,
          ];
        }
      }
    })
    .addCase(updateFcmToken.rejected, (state, action) => {
      logger.error('FCM Token update failed (reducer)', action.payload);
    })

    .addCase(updateSponsorSettings.fulfilled, (state, action) => {
      if (state.users.entities[action.payload.id]) {
        state.users.entities[action.payload.id].sponsorSettings =
          action.payload.sponsorSettings;
      }
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(updateSponsorSettings.rejected, (state, action) => {
      state.error = action.payload as string;
      state.status = 'failed';
    })

    // Check onboarding status
    .addCase(checkOnboardingStatus.pending, state => {
      state.status = 'loading';
    })
    .addCase(checkOnboardingStatus.fulfilled, (state, action) => {
      state.onboardingComplete = action.payload.complete;
      state.onboardingData = action.payload.data;
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(checkOnboardingStatus.rejected, (state, action) => {
      // On error, default to showing onboarding
      state.onboardingComplete = false;
      state.status = 'failed';
      state.error = action.payload as string;
    })

    // Complete onboarding
    .addCase(completeOnboarding.pending, state => {
      state.status = 'loading';
    })
    .addCase(completeOnboarding.fulfilled, (state, action) => {
      state.onboardingComplete = true;
      state.onboardingData = action.payload;
      state.onboardingRoute = action.payload;
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(completeOnboarding.rejected, (state, action) => {
      state.status = 'failed';
      state.error = action.payload as string;
    })

    // Sign up and complete onboarding (compound thunk)
    .addCase(signUpAndCompleteOnboarding.pending, state => {
      state.status = 'loading';
    })
    .addCase(signUpAndCompleteOnboarding.fulfilled, (state, action) => {
      state.onboardingComplete = true;
      state.onboardingData = action.payload.onboardingData;
      state.onboardingRoute = action.payload.onboardingData;
      state.isAuthenticated = true;
      state.status = 'succeeded';
      state.error = null;
    })
    .addCase(signUpAndCompleteOnboarding.rejected, (state, action) => {
      state.status = 'failed';
      state.error = action.payload as string;
    });
};
