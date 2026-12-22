import {createAsyncThunk} from '@reduxjs/toolkit';
import {
  createUserWithEmailAndPassword,
  getAuth,
} from '@react-native-firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {UserModel} from '../../../models/UserModel';
import {GroupModel} from '../../../models/GroupModel';
import type {OnboardingData, OnboardingIntent} from '../../../types';
import type {AuthUser} from '../../../types/firebaseAuth';
import {logger} from '../../../utils/logger';
import {ONBOARDING_STORAGE_KEYS} from './onboardingStorageKeys';
import {fetchUserData} from './sessionThunks';

/**
 * Check onboarding status from Firestore (source of truth) with AsyncStorage cache
 */
export const checkOnboardingStatus = createAsyncThunk<
  {complete: boolean; data: OnboardingData | null},
  string, // userId
  {rejectValue: string}
>('auth/checkOnboardingStatus', async (userId, {rejectWithValue}) => {
  try {
    // First, try to get from Firestore (source of truth)
    const firestoreStatus = await UserModel.getOnboardingStatus(userId);

    if (firestoreStatus.complete) {
      // Cache the result in AsyncStorage for offline access
      await AsyncStorage.setItem(`@onboarding_complete_${userId}`, 'true');
      if (firestoreStatus.data) {
        await AsyncStorage.setItem(
          `@onboarding_data_${userId}`,
          JSON.stringify(firestoreStatus.data),
        );
      }
      return firestoreStatus;
    }

    // If Firestore says not complete, check AsyncStorage as fallback (offline case)
    // This handles the case where user completed onboarding offline
    const cachedComplete = await AsyncStorage.getItem(
      `@onboarding_complete_${userId}`,
    );

    if (cachedComplete === 'true') {
      const cachedDataStr = await AsyncStorage.getItem(
        `@onboarding_data_${userId}`,
      );
      const cachedData = cachedDataStr ? JSON.parse(cachedDataStr) : null;
      return {complete: true, data: cachedData};
    }

    // Neither Firestore nor cache has completion - user needs onboarding
    return {complete: false, data: null};
  } catch (error: any) {
    logger.error('Error checking onboarding status', error);

    // On error, fall back to AsyncStorage cache
    try {
      const cachedComplete = await AsyncStorage.getItem(
        `@onboarding_complete_${userId}`,
      );
      if (cachedComplete === 'true') {
        const cachedDataStr = await AsyncStorage.getItem(
          `@onboarding_data_${userId}`,
        );
        const cachedData = cachedDataStr ? JSON.parse(cachedDataStr) : null;
        return {complete: true, data: cachedData};
      }
    } catch (cacheError) {
      logger.error('Error reading cache', cacheError);
    }

    return rejectWithValue(
      error.message || 'Failed to check onboarding status',
    );
  }
});

/**
 * Complete onboarding and save to Firestore + AsyncStorage cache
 */
export const completeOnboarding = createAsyncThunk<
  OnboardingData,
  {
    userId: string;
    intent: OnboardingIntent;
    groupId: string | null;
    action?: 'create' | 'claim';
  },
  {rejectValue: string}
>(
  'auth/completeOnboarding',
  async ({userId, intent, groupId, action}, {rejectWithValue}) => {
    try {
      const onboardingData: OnboardingData = {
        intent,
        groupId,
        action,
        completedAt: Date.now(),
      };

      // Save to Firestore (source of truth)
      await UserModel.setOnboardingComplete(userId, onboardingData);

      // Cache in AsyncStorage for offline access
      await AsyncStorage.setItem(`@onboarding_complete_${userId}`, 'true');
      await AsyncStorage.setItem(
        `@onboarding_data_${userId}`,
        JSON.stringify(onboardingData),
      );

      // Also update legacy keys for backward compatibility
      await AsyncStorage.setItem(ONBOARDING_STORAGE_KEYS[0], 'true'); // @onboarding_complete
      await AsyncStorage.setItem('@onboarding_intent', intent);
      if (groupId) {
        await AsyncStorage.setItem('@onboarding_group_id', groupId);
      }
      if (action) {
        await AsyncStorage.setItem('@onboarding_action', action);
      }

      return onboardingData;
    } catch (error: any) {
      logger.error('Error completing onboarding', error);
      return rejectWithValue(error.message || 'Failed to complete onboarding');
    }
  },
);

/**
 * Compound thunk: Sign up, optionally join a group, and complete onboarding
 * This provides an atomic operation for the onboarding auth flow
 */
export const signUpAndCompleteOnboarding = createAsyncThunk<
  {
    user: any;
    onboardingData: OnboardingData;
  },
  {
    email: string;
    password: string;
    displayName: string;
    intent: OnboardingIntent;
    groupId?: string | null;
    action?: 'create' | 'claim';
  },
  {rejectValue: string}
>(
  'auth/signUpAndCompleteOnboarding',
  async (
    {email, password, displayName, intent, groupId, action},
    {dispatch, rejectWithValue},
  ) => {
    try {
      // Step 1: Create user account
      const userCredential = await createUserWithEmailAndPassword(
        getAuth(),
        email,
        password,
      );

      await (userCredential.user as unknown as AuthUser).updateProfile({
        displayName,
      });

      // Step 2: Create user profile in Firestore
      await UserModel.create({
        uid: userCredential.user.uid,
        email,
        displayName,
        homeGroups: groupId ? [groupId] : [],
      });

      // Step 3: Join group if specified
      if (groupId) {
        try {
          await GroupModel.addMember(groupId, userCredential.user.uid);

          // If claiming admin, submit admin request
          if (action === 'claim') {
            await GroupModel.requestAdminAccess(
              groupId,
              `Requested during onboarding by ${displayName}`,
            );
          }
        } catch (groupError: any) {
          logger.warn(
            'Failed to join group during onboarding',
            groupError.message,
          );
          // Don't fail the entire operation if group join fails
        }
      }

      // Step 4: Complete onboarding
      const onboardingData: OnboardingData = {
        intent,
        groupId: groupId || null,
        action,
        completedAt: Date.now(),
      };

      await UserModel.setOnboardingComplete(
        userCredential.user.uid,
        onboardingData,
      );

      // Cache in AsyncStorage
      await AsyncStorage.setItem(
        `@onboarding_complete_${userCredential.user.uid}`,
        'true',
      );
      await AsyncStorage.setItem(
        `@onboarding_data_${userCredential.user.uid}`,
        JSON.stringify(onboardingData),
      );

      // Update legacy keys
      await AsyncStorage.setItem(ONBOARDING_STORAGE_KEYS[0], 'true');
      await AsyncStorage.setItem('@onboarding_intent', intent);
      if (groupId) {
        await AsyncStorage.setItem('@onboarding_group_id', groupId);
      }
      if (action) {
        await AsyncStorage.setItem('@onboarding_action', action);
      }

      // Fetch user data for state update
      dispatch(fetchUserData(userCredential.user.uid));

      return {
        user: userCredential.user,
        onboardingData,
      };
    } catch (error: any) {
      logger.error('Error in signUpAndCompleteOnboarding', error);

      let errorMessage = 'Failed to complete sign up';
      if (error.code === 'auth/email-already-in-use') {
        errorMessage = 'This email is already registered';
      } else if (error.code === 'auth/weak-password') {
        errorMessage = 'Password is too weak';
      } else if (error.code === 'auth/invalid-email') {
        errorMessage = 'Invalid email address';
      } else if (error.message) {
        errorMessage = error.message;
      }

      return rejectWithValue(errorMessage);
    }
  },
);
