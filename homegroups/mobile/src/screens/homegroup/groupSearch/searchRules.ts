import type {HomeGroup, MeetingType} from '../../../types';
import {
  filterGroupsByQuery,
  truncateAddress,
} from '../../../components/groups/search';
import type {CustomLocation} from '../../../components/groups/search';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';

export type TypeFilter = MeetingType | 'All';
export type Coordinates = {latitude: number; longitude: number};

export const DEFAULT_RADIUS = 25;
export const RADIUS_OPTIONS = [5, 10, 25, 50, 100];
export const TYPE_FILTERS: TypeFilter[] = [
  'All',
  'AA',
  'NA',
  'Celebrate Recovery',
  'Custom',
];

const TYPE_ICONS: Partial<Record<TypeFilter, MaterialDesignIconsIconName>> = {
  All: 'filter-variant-remove',
  AA: 'alpha-a',
  NA: 'alpha-n',
  'Celebrate Recovery': 'party-popper',
  Custom: 'cog',
};

export const LOCATION_MESSAGES = {
  denied: 'Location access denied. Please search for a location manually.',
  blocked: 'Location access is blocked. Please enable it in Settings.',
  requestFailed: 'Error requesting location permission',
  unavailable: 'Unable to get your location. Please search manually.',
};

/** Types outside the filter list (e.g. IOP) have no icon. */
export const typeIconName = (
  type: TypeFilter,
): MaterialDesignIconsIconName | undefined => TYPE_ICONS[type];

export const typeFilterLabel = (type: TypeFilter) =>
  type === 'All' ? 'All Types' : type;

/** Exact type match first, then the local text query; store order kept. */
export function filterGroups(
  groups: HomeGroup[],
  typeFilter: TypeFilter,
  query: string,
): HomeGroup[] {
  let result = [...groups];
  if (typeFilter !== 'All') {
    result = result.filter(group => group.type === typeFilter);
  }
  if (query.trim()) {
    result = filterGroupsByQuery(result, query);
  }
  return result;
}

/** The picked place, only while the screen is searching around it. */
export const pickedPlace = (
  customLocation: CustomLocation | null,
  usingCustomLocation: boolean,
): CustomLocation | null =>
  customLocation && usingCustomLocation ? customLocation : null;

/** Where the screen searches by itself when a location or radius changes. */
export function autoSearchCenter(
  userLocation: Coordinates | null,
  customLocation: CustomLocation | null,
  usingCustomLocation: boolean,
): Coordinates | null {
  if (userLocation && !usingCustomLocation) {
    return userLocation;
  }
  if (customLocation && usingCustomLocation) {
    return customLocation;
  }
  return null;
}

/** Where Retry and a radius pick search. */
export function manualSearchCenter(
  customLocation: CustomLocation | null,
  usingCustomLocation: boolean,
  userLocation: Coordinates | null,
): Coordinates | null {
  if (usingCustomLocation && customLocation) {
    return customLocation;
  }
  return userLocation ?? null;
}

export function headerSubtitle(
  place: CustomLocation | null,
  userLocation: Coordinates | null,
  searchRadius: number,
): string {
  if (place) {
    return `Showing groups near ${truncateAddress(place.address, 20)}`;
  }
  return userLocation
    ? `Showing groups within ${searchRadius} miles of your location`
    : 'Search for recovery groups';
}

export const locationChipText = (place: CustomLocation | null) =>
  place ? truncateAddress(place.address, 15) : 'Search Location';

export function emptyMessage(state: {
  userLocation: Coordinates | null;
  customLocation: CustomLocation | null;
  groupsError: string | null;
  nearbyCount: number;
  searchRadius: number;
}): string {
  if (!state.userLocation && !state.customLocation) {
    return 'Search for a location to find groups';
  }
  if (state.groupsError) {
    return 'Error loading groups. Please try again later.';
  }
  return state.nearbyCount === 0
    ? `No groups found within ${state.searchRadius} miles`
    : 'No groups match your current filters';
}

export const isJoined = (joinedIds: string[], groupId?: string) =>
  Boolean(groupId) && joinedIds.includes(groupId!);

/** Error code 1 is PERMISSION_DENIED: send the user to a manual search. */
export const geolocationFailure = (code: number) =>
  code === 1
    ? {message: LOCATION_MESSAGES.denied, openPicker: true}
    : {message: LOCATION_MESSAGES.unavailable, openPicker: false};
