import {useCallback, useEffect, useState} from 'react';
import {Alert, PermissionsAndroid, Platform} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import {
  PERMISSIONS,
  request,
  RESULTS,
  openSettings,
} from 'react-native-permissions';
import {logger} from '../../../utils/logger';
import {
  LOCATION_MESSAGES,
  geolocationFailure,
  type Coordinates,
} from './searchRules';

type DeviceLocation = {
  userLocation: Coordinates | null;
  locationError: string | null;
};

/**
 * Asks for location permission and reads the device position once, each
 * time the screen goes back to searching around the device. Coordinates are
 * never logged.
 *
 * `setShowLocationPicker` must be stable (a state setter): it opens the
 * manual location search when the user says no.
 */
export function useDeviceLocation(
  usingCustomLocation: boolean,
  setShowLocationPicker: (show: boolean) => void,
): DeviceLocation {
  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const denied = useCallback(() => {
    setLocationError(LOCATION_MESSAGES.denied);
    setShowLocationPicker(true);
    return false;
  }, [setShowLocationPicker]);

  const getOneTimeLocation = useCallback(() => {
    setLocationError(null);
    Geolocation.getCurrentPosition(
      position => {
        setUserLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      error => {
        logger.warn('Reading the device location', error);
        const failure = geolocationFailure(error.code);
        setLocationError(failure.message);
        if (failure.openPicker) {
          setShowLocationPicker(true);
        }
      },
      {enableHighAccuracy: false, timeout: 30000, maximumAge: 1000 * 60 * 5},
    );
  }, [setShowLocationPicker]);

  const requestIos = useCallback(async () => {
    const result = await request(PERMISSIONS.IOS.LOCATION_WHEN_IN_USE);
    if (result === RESULTS.GRANTED) {
      getOneTimeLocation();
      return true;
    }
    if (result !== RESULTS.BLOCKED) {
      return denied();
    }
    Alert.alert(
      'Location Permission Required',
      'Please enable location access in Settings to find groups near you.',
      [
        {text: 'Open Settings', onPress: () => openSettings()},
        {
          text: 'Search Manually',
          onPress: () => {
            setShowLocationPicker(true);
          },
          style: 'cancel',
        },
      ],
    );
    setLocationError(LOCATION_MESSAGES.blocked);
    return false;
  }, [denied, getOneTimeLocation, setShowLocationPicker]);

  const requestAndroid = useCallback(async () => {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Location Access Required',
        message:
          'This app needs to access your location to find nearby groups.',
        buttonPositive: 'OK',
        buttonNegative: 'Not Now',
      },
    );
    if (granted === PermissionsAndroid.RESULTS.GRANTED) {
      getOneTimeLocation();
      return true;
    }
    return denied();
  }, [denied, getOneTimeLocation]);

  const requestLocationPermission = useCallback(async () => {
    try {
      return await (Platform.OS === 'ios' ? requestIos() : requestAndroid());
    } catch (err) {
      logger.warn('Requesting location permission', err);
      setLocationError(LOCATION_MESSAGES.requestFailed);
      return false;
    }
  }, [requestIos, requestAndroid]);

  useEffect(() => {
    if (!usingCustomLocation) {
      requestLocationPermission();
    }
  }, [usingCustomLocation, requestLocationPermission]);

  return {userLocation, locationError};
}
