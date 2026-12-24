import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

interface Props {
  /** The picked place's address, or null when searching near the device. */
  placeLabel: string | null;
  onOpenSearch: () => void;
  onUseMyLocation: () => void;
}

/**
 * Where the Meetings tab searches: the picked place, or the device location.
 * Tapping the chip opens the place search.
 */
export default function MeetingLocationBar({
  placeLabel,
  onOpenSearch,
  onUseMyLocation,
}: Props) {
  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.chip}
        onPress={onOpenSearch}
        accessibilityRole="button"
        accessibilityLabel={
          placeLabel
            ? `Searching near ${placeLabel}. Change location`
            : 'Search near a place'
        }
        testID="meeting-finder-location-chip">
        <Icon name="map-marker" size={18} color="#2196F3" />
        <Text style={styles.chipText} numberOfLines={1}>
          {placeLabel ?? 'Search near a place'}
        </Text>
      </TouchableOpacity>
      {placeLabel ? (
        <TouchableOpacity
          style={styles.useMine}
          onPress={onUseMyLocation}
          testID="meeting-finder-use-my-location">
          <Icon name="crosshairs-gps" size={16} color="#757575" />
          <Text style={styles.useMineText}>Use my location</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 12,
  },
  chip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#E3F2FD',
  },
  chipText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1976D2',
  },
  useMine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  useMineText: {
    fontSize: 13,
    color: '#757575',
  },
});
