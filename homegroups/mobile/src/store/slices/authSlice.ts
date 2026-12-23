/**
 * Auth slice: the Firebase user, their profile entity, onboarding state and
 * session flags. Thunks, lifecycle reducers and selectors live in ./auth/;
 * this file assembles the slice and is the only public entry point, so every
 * importer keeps using '../store/slices/authSlice'.
 */
import {createSlice, createAsyncThunk, PayloadAction} from '@reduxjs/toolkit';
import {getAuth, onAuthStateChanged} from '@react-native-firebase/auth';
import type {AuthUser} from '../../types/firebaseAuth';
import {Location, OnboardingData, OnboardingIntent} from '../../types';
import {initialState} from './auth/authState';
import {addAuthExtraReducers} from './auth/extraReducers';
import {fetchUserData} from './auth/sessionThunks';

// Re-export for convenience
export type {OnboardingData, OnboardingIntent};
export type {AuthState} from './auth/authState';
export {fetchUserData, signIn, signUp, signOut} from './auth/sessionThunks';
export {
  updateDisplayName,
  updateSobrietyDate,
  updateUserPrivacySettings,
  updateUserNotificationSettings,
  updateUserPhoto,
  updateUserPhoneNumber,
  updateFcmToken,
  updateSponsorSettings,
} from './auth/profileThunks';
export {
  checkOnboardingStatus,
  completeOnboarding,
  signUpAndCompleteOnboarding,
} from './auth/onboardingThunks';
export {
  selectUser,
  selectUserData,
  selectAuthStatus,
  selectAuthError,
  selectIsAuthenticated,
  selectUserLocation,
  selectPendingNavigation,
  selectOnboardingData,
  selectOnboardingRoute,
} from './auth/selectors';

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearError: state => {
      state.error = null;
    },
    setUser: (state, action: PayloadAction<AuthUser | null>) => {
      state.user = action.payload;
      state.isAuthenticated = !!action.payload;
    },
    setLocation: (state, action: PayloadAction<Location | null>) => {
      state.location = action.payload;
    },
    setOnboardingComplete: (state, action: PayloadAction<boolean>) => {
      state.onboardingComplete = action.payload;
    },
    setOnboardingData: (
      state,
      action: PayloadAction<OnboardingData | null>,
    ) => {
      state.onboardingData = action.payload;
    },
    clearOnboardingRoute: state => {
      state.onboardingRoute = null;
    },
    setPendingNavigation: (
      state,
      action: PayloadAction<{route: string; params: any} | null>,
    ) => {
      state.pendingNavigation = action.payload;
    },
    clearPendingNavigation: state => {
      state.pendingNavigation = null;
    },
    login: state => {
      state.isAuthenticated = true;
      state.error = null;
    },
    logout: state => {
      state.isAuthenticated = false;
      state.error = null;
    },
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },
  },
  extraReducers: addAuthExtraReducers,
});

export const {
  clearError,
  setUser,
  setLocation,
  setPendingNavigation,
  clearPendingNavigation,
  login,
  logout,
  setLoading,
  setError,
  setOnboardingComplete,
  setOnboardingData,
  clearOnboardingRoute,
} = authSlice.actions;

export const checkAuthState = createAsyncThunk(
  'auth/checkAuthState',
  async (_, {dispatch}) => {
    return new Promise<AuthUser | null>(resolve => {
      const subscriber = onAuthStateChanged(getAuth(), authUser => {
        // Type-only cast: the same native User object as before.
        const user = authUser as AuthUser | null;
        dispatch(setUser(user));
        if (user) {
          dispatch(fetchUserData(user.uid));
        } else {
        }
        resolve(user);
        subscriber();
      });
    });
  },
);

export default authSlice.reducer;
