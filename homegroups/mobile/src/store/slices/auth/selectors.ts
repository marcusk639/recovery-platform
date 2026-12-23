import {createSelector} from '@reduxjs/toolkit';
import type {RootState} from '../../types';
import {usersAdapter} from './authState';

// Memoized selectors
const usersSelectors = usersAdapter.getSelectors<RootState>(
  state => state.auth.users,
);

export const selectUser = (state: RootState) => state.auth.user;
export const selectUserData = createSelector(
  [usersSelectors.selectAll, (state: RootState) => state.auth.user?.uid],
  (users, currentUserId) => {
    if (!currentUserId) return null;
    return users.find(user => user.id === currentUserId) || null;
  },
);
export const selectAuthStatus = (state: RootState) => state.auth.status;
export const selectAuthError = (state: RootState) => state.auth.error;
export const selectIsAuthenticated = (state: RootState) =>
  state.auth.isAuthenticated;
export const selectUserLocation = (state: RootState) => state.auth.location;
export const selectPendingNavigation = (state: RootState) =>
  state.auth.pendingNavigation;
export const selectOnboardingData = (state: RootState) =>
  state.auth.onboardingData;
export const selectOnboardingRoute = (state: RootState) =>
  state.auth.onboardingRoute;
