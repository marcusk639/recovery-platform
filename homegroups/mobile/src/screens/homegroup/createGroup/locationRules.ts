/**
 * Pure rules for places picked in the create-group wizard. Moved verbatim
 * from CreateGroupScreen, address-parsing quirks included (see the
 * characterization suites).
 */
import type {Meeting} from '../../../types';
import {streetTypes} from '../../../utils/locationUtils';
import type {GroupLocationForm} from './createGroupRules';

/** What LocationPicker hands to onLocationSelect. */
export type PickedPlace = {
  address: string;
  latitude: number;
  longitude: number;
  placeName?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
};

/**
 * Parses "123 Main St, City, ST 12345, Country" when the picker leaves out a
 * city, state or zip. Given parts are used only on some branches.
 */
function parsedAddressParts(place: PickedPlace): Partial<Meeting> {
  const parts: Partial<Meeting> = {};
  const addressParts = place.address.split(',').map(part => part.trim());
  const firstPart = addressParts[0];
  if (streetTypes.some(type => firstPart.toLowerCase().includes(type))) {
    parts.street = firstPart;
  } else {
    parts.city = firstPart;
  }
  if (addressParts.length < 2) {
    return parts;
  }
  if (!place.city) {
    parts.city = addressParts[1] || '';
  } else {
    parts.city = place.city;
  }
  if ((!place.state || !place.zip) && addressParts.length > 2) {
    const stateZipPart = addressParts[2] || '';
    const stateZipMatch = stateZipPart.match(/([A-Z]{2})\s*(\d{5})?/);
    if (stateZipMatch) {
      if (!place.state && stateZipMatch[1]) {
        parts.state = stateZipMatch[1];
      }
      if (!place.zip && stateZipMatch[2]) {
        parts.zip = stateZipMatch[2];
      }
    } else if (!place.state) {
      parts.state = stateZipPart.split(' ')[0] || '';
    }
  } else {
    if (place.state) {
      parts.state = place.state;
    }
    if (place.zip) {
      parts.zip = place.zip;
    }
  }
  return parts;
}

/** The fields a picked place sets on the meeting being edited. */
export function meetingLocationUpdates(
  place: PickedPlace,
  meeting: Meeting,
): Partial<Meeting> {
  const updates: Partial<Meeting> = {address: place.address || ''};
  if (place.latitude) {
    updates.lat = place.latitude;
  }
  if (place.longitude) {
    updates.lng = place.longitude;
  }
  if (place.placeName && !meeting.location) {
    updates.location = place.placeName;
  }
  if (place.country && !meeting.country) {
    updates.country = place.country;
  }
  if (place.address && (!place.city || !place.state || !place.zip)) {
    return {...updates, ...parsedAddressParts(place)};
  }
  if (place.city) {
    updates.city = place.city;
  }
  if (place.state) {
    updates.state = place.state;
  }
  if (place.zip) {
    updates.zip = place.zip;
  }
  return updates;
}

/** A meeting with a parsed street but no address takes the street. */
export const needsStreetFallback = (meeting: Meeting) =>
  !meeting.address && !!meeting.street;

/** The custom group location after a place is picked. */
export function groupLocationFromPlace(
  current: GroupLocationForm,
  place: PickedPlace,
): GroupLocationForm {
  return {
    ...current,
    address: place.address || '',
    city: place.city || '',
    state: place.state || '',
    zip: place.zip || '',
    latitude: place.latitude,
    longitude: place.longitude,
    locationName: place.placeName || current.locationName,
  };
}

/** What the group's LocationPicker starts from. */
export const groupAddressText = (location: GroupLocationForm) =>
  location.address
    ? `${location.address}, ${location.city}, ${location.state} ${location.zip}`
    : '';
