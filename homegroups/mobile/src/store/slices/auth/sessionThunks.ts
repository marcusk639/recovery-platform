import {createAsyncThunk} from '@reduxjs/toolkit';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from '@react-native-firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {UserModel} from '../../../models/UserModel';
import type {User} from '../../../types';
import type {AuthUser} from '../../../types/firebaseAuth';
import {logger} from '../../../utils/logger';
import type {UserData} from './authState';
import {mapUserToSliceData} from './mapUserToSliceData';
import {ONBOARDING_STORAGE_KEYS} from './onboardingStorageKeys';

export const fetchUserData = createAsyncThunk<
  UserData | null,
  string,
  {rejectValue: string}
>('auth/fetchUserData', async (uid: string, {rejectWithValue}) => {
  try {
    const user: User | null = await UserModel.getById(uid);
    const userData = mapUserToSliceData(user);
    if (!userData) {
      logger.warn('No user document found or mapping failed for user');
    }
    return userData;
  } catch (error: any) {
    logger.error('Fetch user data error (UserModel)', error);
    return rejectWithValue(error.message || 'Failed to fetch user data');
  }
});

export const signIn = createAsyncThunk(
  'auth/signIn',
  async (
    {email, password}: {email: string; password: string},
    {dispatch, rejectWithValue},
  ) => {
    try {
      const userCredential = await signInWithEmailAndPassword(
        getAuth(),
        email,
        password,
      );
      dispatch(fetchUserData(userCredential.user.uid));
      return userCredential.user;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to sign in');
    }
  },
);

export const signUp = createAsyncThunk(
  'auth/signUp',
  async (
    {
      email,
      password,
      displayName,
    }: {email: string; password: string; displayName: string},
    {dispatch, rejectWithValue},
  ) => {
    try {
      const userCredential = await createUserWithEmailAndPassword(
        getAuth(),
        email,
        password,
      );

      await (userCredential.user as unknown as AuthUser).updateProfile({
        displayName,
      });

      await UserModel.create({
        uid: userCredential.user.uid,
        email,
        displayName,
        homeGroups: [],
      });

      dispatch(fetchUserData(userCredential.user.uid));
      return userCredential.user;
    } catch (error: any) {
      return rejectWithValue(error.message || 'Failed to sign up');
    }
  },
);

export const signOut = createAsyncThunk<
  null,
  string | undefined, // Optional userId to clear user-specific cache
  {rejectValue: string}
>('auth/signOut', async (userId, {rejectWithValue}) => {
  try {
    // Clear legacy onboarding data from AsyncStorage
    await AsyncStorage.multiRemove(ONBOARDING_STORAGE_KEYS);

    // Clear user-specific onboarding cache if userId provided
    if (userId) {
      await AsyncStorage.multiRemove([
        `@onboarding_complete_${userId}`,
        `@onboarding_data_${userId}`,
      ]);
    }

    // Sign out from Firebase
    await firebaseSignOut(getAuth());
    return null;
  } catch (error: any) {
    return rejectWithValue(error.message || 'Failed to sign out');
  }
});
