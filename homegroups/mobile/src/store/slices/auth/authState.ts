import {createEntityAdapter} from '@reduxjs/toolkit';
import type {AuthUser} from '../../../types/firebaseAuth';
import type {Location, OnboardingData} from '../../../types';
import type {Sponsorship, SponsorSettings} from '../../../types/sponsorship';

export interface UserData {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  homeGroups?: string[];
  adminGroups?: string[];
  phoneNumber?: string | null;
  showPhoneNumber?: boolean;
  showSobrietyDate?: boolean;
  sobrietyStartDate: string | null;
  subscriptionTier: 'free' | 'plus';
  subscriptionValidUntil: string | null;
  role?: 'user' | 'admin';
  favoriteMeetings?: string[];
  notificationSettings?: {
    meetings?: boolean;
    announcements?: boolean;
    celebrations?: boolean;
    sponsorship?: boolean;
    dailyReflections?: boolean;
    allowPushNotifications?: boolean;
  } | null;
  privacySettings?: {
    allowDirectMessages?: boolean;
    sponsorship?: boolean;
  } | null;
  fcmTokens?: string[];
  sponsorship?: Sponsorship;
  customerId?: string;
  sponsorSettings?: SponsorSettings;
}

// Define entity types
export interface UserEntity extends UserData {
  id: string;
}

// Create entity adapter
export const usersAdapter = createEntityAdapter<UserEntity>();

// Update action payload types
export interface UpdateDisplayNamePayload {
  id: string;
  displayName: string;
}

export interface UpdateSobrietyDatePayload {
  id: string;
  sobrietyStartDate: string | null;
}

export interface UpdateUserPhotoPayload {
  id: string;
  photoURL: string | null;
}

export interface UpdateUserPhoneNumberPayload {
  id: string;
  phoneNumber: string | null;
}

export interface AuthState {
  user: AuthUser | null;
  onboardingComplete: boolean | null; // null = not checked yet
  onboardingData: OnboardingData | null;
  onboardingRoute: OnboardingData | null;
  users: ReturnType<typeof usersAdapter.getInitialState>;
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
  isAuthenticated: boolean;
  lastFetched: number | null;
  location: Location | null;
  pendingNavigation: {route: string; params: any} | null;
  loading: boolean;
}

export const initialState: AuthState = {
  user: null,
  onboardingComplete: null,
  onboardingData: null,
  onboardingRoute: null,
  users: usersAdapter.getInitialState(),
  status: 'idle',
  error: null,
  isAuthenticated: false,
  lastFetched: null,
  location: null,
  pendingNavigation: null,
  loading: false,
};
