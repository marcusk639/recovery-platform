import {useEffect, useRef, useState} from 'react';
import type {Location} from '../../../types';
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
 * The device location plus a place chosen in the picker. A newly chosen place
 * is searched; the device location still drives distances.
 */
export function useMeetingLocation(
  hasMeetings: boolean,
  fetchNear: (location: Location) => void,
) {
  const {locationError, deviceLocation} = useDeviceLocation(hasMeetings);
  const [customLocation, setCustomLocation] = useState<Location | null>(null);
  const [customAddress, setCustomAddress] = useState<string | null>(null);
  const [usingCustom, setUsingCustom] = useState(false);

  // Search whenever the chosen coordinates (or the switch to them) change,
  // with the place and filters of that render. Keyed on lat/lng, so choosing
  // the same spot again does not search again.
  const latest = useRef({fetchNear, customLocation});
  useEffect(() => {
    latest.current = {fetchNear, customLocation};
  });
  const lat = customLocation?.lat;
  const lng = customLocation?.lng;
  useEffect(() => {
    const place = latest.current.customLocation;
    if (usingCustom && place) {
      latest.current.fetchNear(place);
    }
  }, [lat, lng, usingCustom]);

  // Only records the place: LocationPicker can call a stale copy of this
  // after an await, so it must not read or act on state itself.
  const chooseCustomLocation = (place: PickedPlace) => {
    setCustomLocation({
      lat: place.latitude,
      lng: place.longitude,
      city: place.city,
      state: place.state,
      zip: place.zip,
    });
    setCustomAddress(place.address);
    setUsingCustom(true);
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
