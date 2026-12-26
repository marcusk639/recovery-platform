import {useCallback, useEffect, useRef, useState} from 'react';
import {PermissionsAndroid, Platform} from 'react-native';
import Geolocation from '@react-native-community/geolocation';

import {useAppDispatch} from '../../../store';
import {
  setUserLocation as setReduxUserLocation,
  fetchMeetings,
} from '../../../store/slices/meetingsSlice';
import type {LocationPickerResult} from '../../../components/groups/search/types';
import type {DaysAndTimes, Location, MeetingType} from '../../../types';

const requestLocationPermission = async (): Promise<boolean> => {
  if (Platform.OS === 'android') {
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Permission',
          message: 'Homegroups needs your location to find meetings near you.',
          buttonPositive: 'OK',
        },
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }
  return true;
};

/**
 * Where the Meetings tab searches: the device location (asked for on mount
 * unless one is stored) or a place picked in the place search. A fetch
 * carries the type and day chips selected at that moment.
 */
export function useMeetingFinderLocation(
  reduxUserLocation: Location | null,
  selectedDay: string | null,
  selectedType: 'All' | MeetingType,
) {
  const dispatch = useAppDispatch();

  const [currentUserLocation, setCurrentUserLocation] =
    useState<Location | null>(reduxUserLocation);
  const [locationError, setLocationError] = useState<string | null>(null);
  // A place picked in the location search; null searches near the device.
  const [searchPlace, setSearchPlace] = useState<LocationPickerResult | null>(
    null,
  );
  const [placePickerOpen, setPlacePickerOpen] = useState(false);
  // The GPS callback can be a closure from before a place was picked; it reads
  // the current pick through this ref.
  const searchPlaceRef = useRef<LocationPickerResult | null>(null);
  const searchLocation: Location | null = searchPlace
    ? {lat: searchPlace.latitude, lng: searchPlace.longitude}
    : currentUserLocation;

  // Request location on mount
  useEffect(() => {
    if (!currentUserLocation) {
      getUserLocation();
    }
    // Mount only, as before the split.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchMeetingsWithLocation = useCallback(
    (location: Location) => {
      dispatch(
        fetchMeetings({
          location,
          filters: {
            day: (selectedDay as keyof DaysAndTimes) ?? undefined,
            type: selectedType === 'All' ? undefined : selectedType,
          },
        }),
      );
    },
    [dispatch, selectedDay, selectedType],
  );

  // A fix that arrives after a place was picked only records the device
  // location; it re-searches only when nothing is picked, or when the user
  // asked for their location ("Use my location"), which then drops the pick.
  const getUserLocation = useCallback(
    async (fromUserRequest = false) => {
      setLocationError(null);
      const hasPermission = await requestLocationPermission();
      if (!hasPermission) {
        setLocationError(
          'Location permission denied. Showing all available meetings.',
        );
        return;
      }

      Geolocation.getCurrentPosition(
        position => {
          const location: Location = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          setCurrentUserLocation(location);
          dispatch(setReduxUserLocation(location));
          if (searchPlaceRef.current && !fromUserRequest) {
            return;
          }
          searchPlaceRef.current = null;
          setSearchPlace(null);
          fetchMeetingsWithLocation(location);
        },
        () => {
          setLocationError(
            'Unable to get your location. Showing all meetings.',
          );
        },
        {enableHighAccuracy: true, timeout: 15000, maximumAge: 10000},
      );
    },
    [dispatch, fetchMeetingsWithLocation],
  );

  const handlePlacePicked = (place: LocationPickerResult) => {
    searchPlaceRef.current = place;
    setSearchPlace(place);
    setPlacePickerOpen(false);
    fetchMeetingsWithLocation({lat: place.latitude, lng: place.longitude});
  };

  // The picked place stays until a fix arrives, so a failed fix leaves the
  // list and the header agreeing.
  const handleUseMyLocation = () => {
    getUserLocation(true);
  };

  return {
    currentUserLocation,
    locationError,
    searchPlace,
    searchLocation,
    placePickerOpen,
    setPlacePickerOpen,
    handlePlacePicked,
    handleUseMyLocation,
  };
}
