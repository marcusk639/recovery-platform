// src/components/groups/LocationPicker.tsx

import React, {useState, useEffect, useRef} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import MapView, {Marker, PROVIDER_GOOGLE} from 'react-native-maps';
import {GooglePlacesAutocompleteRef} from 'react-native-google-places-autocomplete';
import {PERMISSIONS, request, RESULTS} from 'react-native-permissions';
import PlacesAutocomplete from './places/PlacesAutocomplete';
import PlaceSearchModal from './places/PlaceSearchModal';
import {PlaceSelection} from './places/placesConfig';
import theme from '../../theme';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../utils/logger';

// Google Maps web-service calls are proxied server-side so no web-services key
// ships in the app bundle:
//   - Reverse geocoding (current location + map-pin drag) -> reverseGeocodeLocation callable.
//   - Places autocomplete + details -> places/PlacesAutocomplete, pointed at the
//     googlePlacesProxy HTTP function (places/placesConfig.ts).
//
// The map render uses PROVIDER_GOOGLE, which reads a SEPARATE native key from
// AndroidManifest.xml / iOS AppDelegate. That key is unavoidably embedded in the
// binary and must be locked down via Google Cloud Console application + API
// restrictions.

export interface LocationProps {
  address: string;
  latitude: number;
  longitude: number;
  placeName?: string;
}

interface LocationPickerProps {
  initialAddress?: string;
  initialLocation?: {
    latitude: number;
    longitude: number;
  };
  onLocationSelect: (location: {
    address: string;
    latitude: number;
    longitude: number;
    placeName?: string;
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
  }) => void;
  error?: string;
  label?: string;
  /**
   * Search in place, with the suggestions under the input. Only for screens
   * that already put the picker at the top (the location search modals). In a
   * form the field opens a full-screen search instead, because an inline
   * dropdown low on the screen opens under the keyboard.
   */
  inlineSearch?: boolean;
}

const LocationPicker: React.FC<LocationPickerProps> = ({
  initialAddress = '',
  initialLocation,
  onLocationSelect,
  error,
  label = 'Location',
  inlineSearch = false,
}) => {
  const [address, setAddress] = useState<string>(initialAddress);
  const [location, setLocation] = useState(initialLocation || null);
  const [placeName, setPlaceName] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [showMap, setShowMap] = useState<boolean>(false);
  const [permissionDenied, setPermissionDenied] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);

  const mapRef = useRef<MapView | null>(null);
  const placesRef = useRef<GooglePlacesAutocompleteRef | null>(null);

  useEffect(() => {
    // Initialize with initial values if provided
    if (initialLocation && initialAddress) {
      setLocation(initialLocation);
      setAddress(initialAddress);
      placesRef.current?.setAddressText(initialAddress);
      setShowMap(true);
    } else if (initialAddress) {
      // If we have an address but no coordinates, still show the address
      setAddress(initialAddress);
      placesRef.current?.setAddressText(initialAddress);
      if (!showMap) {
        // If we don't have coordinates, we'll hide the map but still show the address text
        logger.debug('Showing address without map');
      }
    }
  }, [initialLocation, initialAddress]);

  // Request location permission
  const requestLocationPermission = async () => {
    try {
      const permission =
        Platform.OS === 'ios'
          ? PERMISSIONS.IOS.LOCATION_WHEN_IN_USE
          : PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION;

      const result = await request(permission);

      if (result === RESULTS.GRANTED) {
        return true;
      } else {
        setPermissionDenied(true);
        return false;
      }
    } catch (err) {
      logger.warn('Error requesting location permission', err);
      return false;
    }
  };

  // Get current location
  const getCurrentLocation = async () => {
    setLoading(true);

    const hasPermission = await requestLocationPermission();

    if (!hasPermission) {
      Alert.alert(
        'Location Permission',
        'We need permission to access your location. Please enable location services for this app in your settings.',
        [{text: 'OK', onPress: () => setLoading(false)}],
      );
      return;
    }

    Geolocation.getCurrentPosition(
      async position => {
        const {latitude, longitude} = position.coords;

        setLocation({latitude, longitude});
        setShowMap(true);

        // Reverse geocode to get address (proxied via Cloud Function)
        try {
          const response = await httpsCallable(
            getFunctions(),
            'reverseGeocodeLocation',
          )({latitude, longitude});
          const data = response.data as {results?: any[]};

          if (data.results && data.results.length > 0) {
            const fullAddress = data.results[0].formatted_address;
            setAddress(fullAddress);
            placesRef.current?.setAddressText(fullAddress);

            // Try to extract place name from results
            const addressComponents = data.results[0].address_components;
            const pointOfInterest = addressComponents.find((component: any) =>
              component.types.includes('point_of_interest'),
            );
            const premise = addressComponents.find((component: any) =>
              component.types.includes('premise'),
            );
            const establishment = addressComponents.find((component: any) =>
              component.types.includes('establishment'),
            );

            if (pointOfInterest) {
              setPlaceName(pointOfInterest.long_name);
            } else if (premise) {
              setPlaceName(premise.long_name);
            } else if (establishment) {
              setPlaceName(establishment.long_name);
            }

            // Pass location back to parent
            onLocationSelect({
              address: fullAddress,
              latitude,
              longitude,
              placeName: placeName || undefined,
            });
          }
        } catch (error) {
          logger.error('Error in reverse geocoding', error);
        }

        setLoading(false);
      },
      error => {
        logger.error('Error getting location', error);
        setLoading(false);
        Alert.alert(
          'Location Error',
          'Unable to get your current location. Please enter an address manually.',
        );
      },
      {enableHighAccuracy: true, timeout: 15000, maximumAge: 10000},
    );
  };

  // Handle map marker drag
  const handleMarkerDrag = async (e: any) => {
    const {latitude, longitude} = e.nativeEvent.coordinate;

    setLocation({latitude, longitude});

    // Reverse geocode to get address (proxied via Cloud Function)
    try {
      const response = await httpsCallable(
        getFunctions(),
        'reverseGeocodeLocation',
      )({
        latitude,
        longitude,
      });
      const data = response.data as {results?: any[]};

      if (data.results && data.results.length > 0) {
        const fullAddress = data.results[0].formatted_address;
        setAddress(fullAddress);
        placesRef.current?.setAddressText(fullAddress);

        // Try to extract place name from results as before
        const addressComponents = data.results[0].address_components;
        const pointOfInterest = addressComponents.find((component: any) =>
          component.types.includes('point_of_interest'),
        );
        const premise = addressComponents.find((component: any) =>
          component.types.includes('premise'),
        );
        const establishment = addressComponents.find((component: any) =>
          component.types.includes('establishment'),
        );

        let newPlaceName = '';
        if (pointOfInterest) {
          newPlaceName = pointOfInterest.long_name;
        } else if (premise) {
          newPlaceName = premise.long_name;
        } else if (establishment) {
          newPlaceName = establishment.long_name;
        }

        setPlaceName(newPlaceName);

        // Update location in parent component
        onLocationSelect({
          address: fullAddress,
          latitude,
          longitude,
          placeName: newPlaceName || undefined,
        });
      }
    } catch (error) {
      logger.error('Error in reverse geocoding after drag', error);
    }
  };

  // Handle place selection from autocomplete
  const handlePlaceSelect = (place: PlaceSelection) => {
    setLocation({latitude: place.latitude, longitude: place.longitude});
    setAddress(place.address);
    setPlaceName(place.placeName ?? '');
    setShowMap(true);

    if (mapRef.current) {
      mapRef.current.animateToRegion({
        latitude: place.latitude,
        longitude: place.longitude,
        latitudeDelta: 0.005,
        longitudeDelta: 0.005,
      });
    }

    onLocationSelect(place);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>

      {inlineSearch ? (
        <PlacesAutocomplete ref={placesRef} onSelect={handlePlaceSelect} />
      ) : (
        <>
          <TouchableOpacity
            style={styles.searchField}
            onPress={() => setSearchOpen(true)}
            accessibilityRole="search"
            testID="location-search-field">
            <Text
              style={address ? styles.searchFieldText : styles.searchFieldHint}
              numberOfLines={2}>
              {address || 'Search for a location'}
            </Text>
          </TouchableOpacity>
          <PlaceSearchModal
            visible={searchOpen}
            onClose={() => setSearchOpen(false)}
            onSelect={handlePlaceSelect}
          />
        </>
      )}

      {/* Current Location Button */}
      <View style={styles.locationButtonContainer}>
        <TouchableOpacity
          style={styles.currentLocationButton}
          onPress={getCurrentLocation}
          disabled={loading}>
          {loading ? (
            <ActivityIndicator size="small" color="#2196F3" />
          ) : (
            <Text style={styles.currentLocationText}>Use Current Location</Text>
          )}
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {/* Map View */}
      {showMap && location && (
        <View style={styles.mapContainer}>
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            initialRegion={{
              latitude: location.latitude,
              longitude: location.longitude,
              latitudeDelta: 0.005,
              longitudeDelta: 0.005,
            }}
            showsUserLocation={true}
            showsMyLocationButton={true}
            showsCompass={true}
            moveOnMarkerPress={false}
            loadingEnabled={true}>
            <Marker
              coordinate={{
                latitude: location.latitude,
                longitude: location.longitude,
              }}
              draggable
              onDragEnd={handleMarkerDrag}
              title={placeName || 'Location'}
              description={address}
            />
          </MapView>
        </View>
      )}

      {/* Location Details */}
      {(location && address) || (!location && address) ? (
        <View style={styles.locationDetailsContainer}>
          {placeName && <Text style={styles.placeNameText}>{placeName}</Text>}
          <Text style={styles.addressText}>{address}</Text>
        </View>
      ) : null}

      <Text style={styles.helperText}>
        Search for a location or use your current location. You can also drag
        the pin on the map to adjust the exact location.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 24,
  },
  label: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing.xs,
  },
  searchField: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  searchFieldText: {
    fontSize: 16,
    color: '#212121',
  },
  searchFieldHint: {
    fontSize: 16,
    color: '#757575',
  },
  locationButtonContainer: {
    marginTop: 12,
    marginBottom: 16,
  },
  currentLocationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#E3F2FD',
    alignSelf: 'flex-start',
  },
  currentLocationText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
  },
  errorText: {
    color: '#F44336',
    fontSize: 12,
    marginBottom: 8,
  },
  mapContainer: {
    height: 250,
    marginTop: 16,
    marginBottom: 16,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  map: {
    ...StyleSheet.absoluteFill,
  },
  locationDetailsContainer: {
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  placeNameText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  addressText: {
    fontSize: 14,
    color: '#424242',
  },
  helperText: {
    color: '#757575',
    fontSize: 12,
  },
});

export default LocationPicker;
