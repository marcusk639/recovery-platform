import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {useAppSelector} from '../../../store';
import {selectGroupsError} from '../../../store/slices/groupsSlice';
import {useGroupSearch} from '../../../components/groups/search';
import type {
  CustomLocation,
  LocationPickerResult,
} from '../../../components/groups/search';
import type {HomeGroup} from '../../../types';
import {useDeviceLocation} from './useDeviceLocation';
import {
  DEFAULT_RADIUS,
  autoSearchCenter,
  manualSearchCenter,
  pickedPlace,
  type Coordinates,
} from './searchRules';

export type LocationSearch = {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  isLoading: boolean;
  nearbyGroups: HomeGroup[];
  groupsError: string | null;
  userLocation: Coordinates | null;
  locationError: string | null;
  customLocation: CustomLocation | null;
  /** The picked place while the screen searches around it, else null. */
  place: CustomLocation | null;
  searchRadius: number;
  showLocationPicker: boolean;
  setShowLocationPicker: (show: boolean) => void;
  selectLocation: (location: LocationPickerResult) => void;
  resetToDevice: () => void;
  changeRadius: (radius: number) => void;
  retry: () => void;
};

/**
 * Searches nearby groups around the device or a picked place. Re-searches
 * whenever the location, the mode or the radius changes.
 */
export function useLocationSearch(): LocationSearch {
  const {
    searchQuery,
    setSearchQuery,
    customLocation,
    isLoading,
    nearbyGroups,
    handleLocationSelect,
    clearCustomLocation,
    searchByLocation,
  } = useGroupSearch({
    enableTextSearch: false, // The screen filters locally instead.
    initialRadius: DEFAULT_RADIUS,
  });

  const [searchRadius, setSearchRadius] = useState<number>(DEFAULT_RADIUS);
  const [usingCustomLocation, setUsingCustomLocation] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const groupsError = useAppSelector(selectGroupsError);

  const {userLocation, locationError} = useDeviceLocation(
    usingCustomLocation,
    setShowLocationPicker,
  );

  useEffect(() => {
    const center = autoSearchCenter(
      userLocation,
      customLocation,
      usingCustomLocation,
    );
    if (center) {
      searchByLocation(center.latitude, center.longitude, searchRadius);
    } else if (locationError && !usingCustomLocation) {
      Alert.alert(
        'Location Error',
        'Could not get your location. Please use the location search to find groups.',
      );
    }
  }, [
    userLocation,
    customLocation,
    locationError,
    usingCustomLocation,
    searchRadius,
    searchByLocation,
  ]);

  useEffect(() => {
    if (groupsError) {
      Alert.alert(
        'Error',
        'Failed to load nearby groups. Please try again later.',
      );
    }
  }, [groupsError]);

  const searchAround = (radius: number) => {
    const center = manualSearchCenter(
      customLocation,
      usingCustomLocation,
      userLocation,
    );
    if (center) {
      searchByLocation(center.latitude, center.longitude, radius);
    }
  };

  return {
    searchQuery,
    setSearchQuery,
    isLoading,
    nearbyGroups,
    groupsError,
    userLocation,
    locationError,
    customLocation,
    place: pickedPlace(customLocation, usingCustomLocation),
    searchRadius,
    showLocationPicker,
    setShowLocationPicker,
    selectLocation: location => {
      handleLocationSelect(location);
      setUsingCustomLocation(true);
      setShowLocationPicker(false);
    },
    resetToDevice: () => {
      clearCustomLocation();
      setUsingCustomLocation(false);
    },
    changeRadius: radius => {
      setSearchRadius(radius);
      searchAround(radius);
    },
    retry: () => searchAround(searchRadius),
  };
}
