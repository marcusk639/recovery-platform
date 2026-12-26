import React from 'react';
import {Text, View} from 'react-native';
import type {LocationPickerResult} from '../../../components/groups/search/types';
import type {Location} from '../../../types';
import {styles} from './styles';

interface Props {
  searchPlace: LocationPickerResult | null;
  locationError: string | null;
  currentUserLocation: Location | null;
}

/** The tab title, and where it searches: the pick, an error, or the device. */
export default function MeetingFinderHeader({
  searchPlace,
  locationError,
  currentUserLocation,
}: Props) {
  return (
    <View style={styles.header}>
      <Text style={styles.headerTitle}>Find Meetings</Text>
      {searchPlace ? (
        <Text style={styles.headerSubtitle} numberOfLines={1}>
          Near {searchPlace.address}
        </Text>
      ) : locationError ? (
        <Text style={styles.locationError}>{locationError}</Text>
      ) : currentUserLocation ? (
        <Text style={styles.headerSubtitle}>Near your location</Text>
      ) : (
        <Text style={styles.headerSubtitle}>Finding your location...</Text>
      )}
    </View>
  );
}
