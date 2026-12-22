import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {SearchInput} from '../../../components/groups/search';

type Props = {
  query: string;
  onQueryChange: (query: string) => void;
  typeLabel: string;
  onOpenTypeFilter: () => void;
  /** The radius chip shows only when there is a location to search around. */
  showRadius: boolean;
  searchRadius: number;
  onOpenRadiusFilter: () => void;
  locationChipText: string;
  onOpenLocationPicker: () => void;
  /** "Use my location" shows while a picked place is in use. */
  showUseMyLocation: boolean;
  onUseMyLocation: () => void;
};

export function SearchControls(props: Props) {
  return (
    <View style={styles.searchContainer}>
      <SearchInput
        value={props.query}
        onChangeText={props.onQueryChange}
        iconName="magnify"
        placeholder="Search by name or description"
        containerStyle={styles.searchInputContainer}
        testID="group-search-input"
      />

      <View style={styles.filterButtonsRow}>
        <TouchableOpacity
          style={styles.filterButton}
          onPress={props.onOpenTypeFilter}>
          <Icon name="filter-variant" size={18} color="#2196F3" />
          <Text style={styles.filterButtonText}>{props.typeLabel}</Text>
        </TouchableOpacity>

        {props.showRadius && (
          <TouchableOpacity
            style={styles.filterButton}
            onPress={props.onOpenRadiusFilter}>
            <Icon name="map-marker-radius" size={18} color="#2196F3" />
            <Text style={styles.filterButtonText}>
              {props.searchRadius} miles
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.locationButton}
          onPress={props.onOpenLocationPicker}>
          <Icon name="map-marker" size={18} color="#2196F3" />
          <Text style={styles.locationButtonText} numberOfLines={1}>
            {props.locationChipText}
          </Text>
        </TouchableOpacity>
      </View>

      {props.showUseMyLocation && (
        <TouchableOpacity
          style={styles.clearLocationButton}
          onPress={props.onUseMyLocation}>
          <Icon name="close-circle" size={16} color="#757575" />
          <Text style={styles.clearLocationText}>Use my location</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  searchContainer: {
    padding: 16,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  searchInputContainer: {
    marginBottom: 12,
  },
  filterButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginBottom: 12,
    gap: 8,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  filterButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
    marginLeft: 4,
  },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#E3F2FD',
    borderRadius: 16,
    maxWidth: 150,
  },
  locationButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
    marginLeft: 4,
    flexShrink: 1,
  },
  clearLocationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 4,
  },
  clearLocationText: {
    fontSize: 13,
    color: '#757575',
  },
});
