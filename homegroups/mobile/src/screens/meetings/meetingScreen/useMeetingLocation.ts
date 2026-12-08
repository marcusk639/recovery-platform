import {useState} from 'react';
import type {Location} from '../../../types';
import {shouldFetchCustomLocation} from './meetingScreenRules';
import {useDeviceLocation} from './useDeviceLocation';

/** What LocationPicker reports for a chosen place. */
export type PickedPlace = {
  address: string;
  latitude: number;
  longitude: number;
  city?: string;
  state?: string;
  zip?: string;
};

/**
 * The device location plus a place chosen in the picker. Choosing a new place
 * searches there; the device location still drives distances.
 */
export function useMeetingLocation(
  hasMeetings: boolean,
  fetchNear: (location: Location) => void,
) {
  const {locationError, deviceLocation} = useDeviceLocation(hasMeetings);
  const [customLocation, setCustomLocation] = useState<Location | null>(null);
  const [customAddress, setCustomAddress] = useState<string | null>(null);
  const [usingCustom, setUsingCustom] = useState(false);

  const chooseCustomLocation = (place: PickedPlace) => {
    const next: Location = {
      lat: place.latitude,
      lng: place.longitude,
      city: place.city,
      state: place.state,
      zip: place.zip,
    };
    const searchThere = shouldFetchCustomLocation(
      usingCustom,
      customLocation,
      next,
    );
    setCustomLocation(next);
    setCustomAddress(place.address);
    setUsingCustom(true);
    if (searchThere) {
      fetchNear(next);
    }
  };

  const clearCustomLocation = () => {
    setUsingCustom(false);
    setCustomLocation(null);
    setCustomAddress(null);
  };

  return {
    locationError,
    deviceLocation,
    customAddress,
    usingCustom,
    /** Where searches run: the chosen place, else the device. */
    activeLocation: usingCustom ? customLocation : deviceLocation,
    chooseCustomLocation,
    clearCustomLocation,
  };
}
