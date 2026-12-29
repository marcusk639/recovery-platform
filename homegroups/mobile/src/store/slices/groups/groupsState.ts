/**
 * State shape, entity adapter and request-tracking helpers for the groups
 * slice. Shared by its thunks, reducers and selectors.
 */
import {createEntityAdapter} from '@reduxjs/toolkit';
import {getAuth} from '@react-native-firebase/auth';
import type {HomeGroup} from '../../../types';

// Define proper entity types
export interface GroupEntity extends HomeGroup {
  id: string;
}

// Create entity adapter for better performance
export const groupsAdapter = createEntityAdapter({
  selectId: (group: GroupEntity) => group.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

// Update state interface
export interface GroupsState {
  groups: ReturnType<typeof groupsAdapter.getInitialState>;
  memberGroups: string[];
  adminGroups: string[];
  /**
   * The uid `memberGroups`/`adminGroups` were loaded for. Group membership is
   * sensitive, so a membership list is only ever shown to the user it was read
   * for — never to whoever happens to be signed in later.
   */
  memberGroupsUserId: string | null;
  /**
   * In-flight `fetchUserGroups` requests, keyed by requestId, each holding the
   * uid that was signed in when the read was issued. An entry is removed when
   * the read settles, and when anything invalidates it (the user switched, or
   * the user changed their own membership), so a late payload carrying another
   * user's — or pre-change — membership can be recognised and dropped.
   */
  membershipRequests: Record<string, string | null>;
  /**
   * In-flight membership *mutations* (join/create), keyed by requestId, each
   * holding the uid that issued it. Separate from `membershipRequests`
   * because a mutation invalidates in-flight reads but must NOT invalidate a
   * sibling mutation the same user started concurrently.
   */
  membershipMutations: Record<string, string | null>;
  nearbyGroups: HomeGroup[];
  searchResults: HomeGroup[];
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
  lastFetched: Record<string, number>;
}

// Update initial state
export const initialState: GroupsState = {
  groups: groupsAdapter.getInitialState(),
  memberGroups: [],
  adminGroups: [],
  memberGroupsUserId: null,
  membershipRequests: {},
  membershipMutations: {},
  nearbyGroups: [],
  searchResults: [],
  status: 'idle',
  error: null,
  lastFetched: {},
};

// Constants
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache TTL

/** The uid Firebase currently considers signed in, or null if nobody is. */
export const signedInUid = (): string | null =>
  getAuth().currentUser?.uid ?? null;

/**
 * Whether a settled join/create may still speak for the signed-in user's
 * membership: it must still be tracked — `setUser` drops mutations issued for
 * anyone else — and the uid it was issued for must still be the one signed
 * in. Consumes the entry either way, so a mutation is honoured at most once.
 * (fetchUserGroups.fulfilled makes its own check inline.)
 */
export const isCurrentUsersMutation = (
  state: GroupsState,
  requestId: string,
): boolean => {
  const issuedForUid = state.membershipMutations[requestId];
  const stillTracked = requestId in state.membershipMutations;
  delete state.membershipMutations[requestId];
  return stillTracked && issuedForUid === signedInUid();
};

// Helper function to check if data is stale
export const isDataStale = (lastFetched: number | undefined): boolean => {
  if (!lastFetched) return true;
  return Date.now() - lastFetched > CACHE_TTL;
};
