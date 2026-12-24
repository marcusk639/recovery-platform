import React, {forwardRef} from 'react';
import {StyleSheet} from 'react-native';
import 'react-native-get-random-values';
import {
  GooglePlacesAutocomplete,
  GooglePlacesAutocompleteRef,
} from 'react-native-google-places-autocomplete';
import {logger} from '../../../utils/logger';
import {
  PLACES_PROXY_URL,
  PLACES_QUERY,
  PlaceSelection,
  toPlaceSelection,
} from './placesConfig';

interface Props {
  onSelect: (place: PlaceSelection) => void;
  placeholder?: string;
  autoFocus?: boolean;
  testID?: string;
}

/**
 * The one Google Places autocomplete in the app. Its suggestion list sits in
 * the layout right under the input (not absolutely positioned, which got
 * clipped or covered), and taps reach it while the keyboard is open.
 */
const PlacesAutocomplete = forwardRef<GooglePlacesAutocompleteRef, Props>(
  (
    {onSelect, placeholder = 'Search for a location', autoFocus, testID},
    ref,
  ) => (
    <GooglePlacesAutocomplete
      ref={ref}
      placeholder={placeholder}
      onPress={(data, details) => {
        const place = toPlaceSelection(details, data?.description);
        if (place) {
          onSelect(place);
        }
      }}
      requestUrl={{useOnPlatform: 'all', url: PLACES_PROXY_URL}}
      query={PLACES_QUERY}
      fetchDetails={true}
      onFail={error => logger.error('Places API Error', error)}
      minLength={2}
      debounce={300}
      enablePoweredByContainer={false}
      keyboardShouldPersistTaps="always"
      keepResultsAfterBlur={true}
      textInputProps={{
        autoFocus,
        placeholderTextColor: '#757575',
        testID,
      }}
      styles={{
        container: styles.container,
        textInput: styles.textInput,
        listView: styles.listView,
        row: styles.row,
        description: styles.description,
        separator: styles.separator,
      }}
    />
  ),
);

PlacesAutocomplete.displayName = 'PlacesAutocomplete';

const styles = StyleSheet.create({
  container: {
    flex: 0,
  },
  textInput: {
    height: 50,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#212121',
  },
  listView: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    marginTop: 4,
  },
  row: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  description: {
    fontSize: 15,
    color: '#212121',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E0E0E0',
  },
});

export default PlacesAutocomplete;
