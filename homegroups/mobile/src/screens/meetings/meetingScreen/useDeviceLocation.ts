import {useCallback, useEffect, useState} from 'react';
import Geolocation from '@react-native-community/geolocation';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchMeetings,
  selectUserLocation,
  setUserLocation,
} from '../../../store/slices/meetingsSlice';
import type {Location} from '../../../types';
import {logger} from '../../../utils/logger';
import {logFixError} from './failureLogging';
import {fetchFilters} from './meetingScreenRules';
import {requestLocationPermission} from './requestLocationPermission';

type Fix = {coords: {latitude: number; longitude: number}};

const FIX_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 10000,
};

// The first-load search runs before any filter can be chosen, and a late fix
// still searches with these, never with filters picked while it was pending.
const FIRST_LOAD_FILTERS = fetchFilters(null, 'All');

/**
 * Asks for one device fix on first load when no meetings are loaded yet,
 * stores it and searches near it. Starts from the location in the store.
 */
export function useDeviceLocation(hasMeetings: boolean) {
  const dispatch = useAppDispatch();
  const storedLocation = useAppSelector(selectUserLocation);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [deviceLocation, setDeviceLocation] = useState<Location | null>(
    storedLocation,
  );

  const locateDevice = useCallback(async () => {
    setLocationError(null);
    if (!(await requestLocationPermission())) {
      setLocationError(
        'Location permission denied. Search for a location manually.',
      );
      return;
    }
    const onFix = (position: Fix) => {
      const location: Location = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
      setDeviceLocation(location);
      dispatch(setUserLocation(location));
      dispatch(fetchMeetings({location, filters: FIRST_LOAD_FILTERS}));
    };
    const onFixError = (error: unknown) => {
      logFixError(error);
      setLocationError(
        'Unable to get your location. Check permissions or search manually.',
      );
    };
    try {
      Geolocation.getCurrentPosition(onFix, onFixError, FIX_OPTIONS);
    } catch (error) {
      logger.error('Starting the device location request', error);
      setLocationError('Error accessing location services');
    }
  }, [dispatch]);

  // Only the first render decides: meetings arriving later must not re-ask.
  const [startedEmpty] = useState(!hasMeetings);
  useEffect(() => {
    if (startedEmpty) {
      locateDevice();
    }
  }, [startedEmpty, locateDevice]);

  return {locationError, deviceLocation};
}
