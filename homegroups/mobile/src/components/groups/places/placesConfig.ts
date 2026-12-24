// Google Places autocomplete and details go through the googlePlacesProxy HTTP
// function (../../../functions/src/http/googlePlacesProxy.ts), which drops the
// client's `key` and adds the real one from Secret Manager, so no web-services
// key ships in the app.
export const PLACES_PROXY_URL =
  'https://us-central1-recovery-connect-cad4b.cloudfunctions.net/googlePlacesProxy';

// No `types` filter: types=address returned only streets ("Austin" listed
// Austin Lanes and Streets, never Austin, TX) and never a venue. Google returns
// at most five predictions per request.
export const PLACES_QUERY = {
  key: 'proxied',
  language: 'en',
};

export interface PlaceSelection {
  address: string;
  latitude: number;
  longitude: number;
  placeName?: string;
}

interface PlaceDetails {
  formatted_address?: string;
  name?: string;
  geometry?: {location?: {lat?: number; lng?: number}};
}

/** The picked place, or null when the details call returned no coordinates. */
export function toPlaceSelection(
  details: PlaceDetails | null | undefined,
  fallbackDescription?: string,
): PlaceSelection | null {
  const lat = details?.geometry?.location?.lat;
  const lng = details?.geometry?.location?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return null;
  }
  return {
    address: details?.formatted_address ?? fallbackDescription ?? '',
    latitude: lat,
    longitude: lng,
    placeName: details?.name || undefined,
  };
}
