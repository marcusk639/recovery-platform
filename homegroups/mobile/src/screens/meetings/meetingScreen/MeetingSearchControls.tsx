import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MeetingFilterControls} from './useMeetingFilters';

type SearchBoxProps = {
  query: string;
  onChange: (query: string) => void;
  isSearching: boolean;
};

function SearchBox({query, onChange, isSearching}: SearchBoxProps) {
  return (
    <View style={styles.searchInputContainer}>
      <Icon
        name="magnify"
        size={20}
        color="#757575"
        style={styles.searchIcon}
      />
      <TextInput
        style={styles.searchInput}
        placeholder="Search by name..."
        value={query}
        onChangeText={onChange}
        returnKeyType="search"
        testID="meetings-search-input"
      />
      {isSearching && (
        <ActivityIndicator
          size="small"
          color="#2196F3"
          style={styles.searchLoadingIndicator}
        />
      )}
    </View>
  );
}

type Props = {
  filters: MeetingFilterControls;
  isSearching: boolean;
  favoritesCount: number;
  onOpenFilters: () => void;
  locationLabel: string;
  onOpenLocation: () => void;
  onReset: () => void;
};

/** The search box and the Favorites, Filters, location and reset chips. */
export function MeetingSearchControls(props: Props) {
  const {filters, favoritesCount} = props;
  const {showFavoritesOnly, typeFilter} = filters.values;
  return (
    <View style={styles.searchControlsContainer}>
      <SearchBox
        query={filters.values.searchQuery}
        onChange={filters.setSearchQuery}
        isSearching={props.isSearching}
      />

      <View style={styles.filterButtonsRow}>
        <TouchableOpacity
          style={[
            styles.filterChipButton,
            showFavoritesOnly && styles.filterChipButtonActive,
          ]}
          onPress={filters.toggleFavoritesOnly}
          testID="meetings-favorites-button">
          <Icon
            name={showFavoritesOnly ? 'heart' : 'heart-outline'}
            size={18}
            color={showFavoritesOnly ? '#FFFFFF' : '#1976D2'}
          />
          <Text
            style={[
              styles.filterChipButtonText,
              showFavoritesOnly && styles.filterChipButtonTextActive,
            ]}>
            {favoritesCount > 0 ? `Favorites (${favoritesCount})` : 'Favorites'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.filterChipButton}
          onPress={props.onOpenFilters}
          testID="meetings-filter-button">
          <Icon name="filter-variant" size={18} color="#1976D2" />
          <Text style={styles.filterChipButtonText}>
            {typeFilter === 'All' ? 'Filters' : typeFilter}
          </Text>
          <Icon name="chevron-down" size={18} color="#1976D2" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.filterChipButton}
          onPress={props.onOpenLocation}
          testID="meetings-location-button">
          <Icon name="map-marker-outline" size={18} color="#1976D2" />
          <Text
            style={styles.filterChipButtonText}
            numberOfLines={1}
            ellipsizeMode="tail">
            {props.locationLabel}
          </Text>
          <Icon name="chevron-down" size={18} color="#1976D2" />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterChipButton, styles.resetChipButton]}
          onPress={props.onReset}
          testID="meetings-reset-filters-button">
          <Icon name="filter-variant-remove" size={18} color="#757575" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  searchControlsContainer: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F0F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 44,
    fontSize: 16,
    color: '#212121',
  },
  searchLoadingIndicator: {
    marginLeft: 8,
  },
  filterButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginBottom: 8,
    gap: 8,
  },
  filterChipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#E3F2FD',
    borderRadius: 16,
  },
  filterChipButtonActive: {
    backgroundColor: '#1976D2',
  },
  filterChipButtonText: {
    color: '#1976D2',
    fontWeight: '600',
    fontSize: 14,
    marginLeft: 4,
    marginRight: 2,
    maxWidth: 100,
  },
  filterChipButtonTextActive: {
    color: '#FFFFFF',
  },
  resetChipButton: {
    backgroundColor: '#F5F5F5',
    paddingHorizontal: 10,
  },
});
