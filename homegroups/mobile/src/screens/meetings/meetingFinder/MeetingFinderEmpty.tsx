import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Location} from '../../../types';
import {styles} from './styles';

interface Props {
  error: string | null;
  searchLocation: Location | null;
  onChooseLocation: () => void;
}

/**
 * The empty list: a load error, a hint to adjust the filters, or, with no
 * location at all, a button that opens the place search.
 */
export default function MeetingFinderEmpty({
  error,
  searchLocation,
  onChooseLocation,
}: Props) {
  return (
    <View style={styles.emptyContainer}>
      <Icon name="calendar-search" size={64} color="#BDBDBD" />
      <Text style={styles.emptyTitle}>No Meetings Found</Text>
      <Text style={styles.emptySubtext}>
        {error
          ? 'Error loading meetings.'
          : searchLocation
          ? 'Try adjusting your filters or location.'
          : 'Choose a place to find meetings near it.'}
      </Text>
      {!searchLocation ? (
        <TouchableOpacity
          style={styles.chooseLocationButton}
          onPress={onChooseLocation}
          testID="meeting-finder-choose-location">
          <Text style={styles.chooseLocationText}>Choose a location</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
