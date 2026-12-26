import React from 'react';
import {Text, TextInput, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

interface Props {
  searchQuery: string;
  onChangeSearchQuery: (text: string) => void;
  showFavoritesOnly: boolean;
  onToggleFavoritesOnly: () => void;
  favoritesCount: number;
}

/** The "Filter by name or address" box and the favourites-only heart. */
export default function MeetingFinderSearchRow({
  searchQuery,
  onChangeSearchQuery,
  showFavoritesOnly,
  onToggleFavoritesOnly,
  favoritesCount,
}: Props) {
  return (
    <View style={styles.searchRow}>
      <View style={styles.searchInputContainer}>
        <Icon
          name="magnify"
          size={20}
          color="#757575"
          style={styles.searchIcon}
        />
        <TextInput
          style={styles.searchInput}
          placeholder="Filter by name or address"
          value={searchQuery}
          onChangeText={onChangeSearchQuery}
          returnKeyType="search"
          testID="meeting-finder-search"
        />
      </View>
      <TouchableOpacity
        style={styles.favoritesBtn}
        onPress={onToggleFavoritesOnly}
        testID="meeting-finder-favorites-btn">
        <Icon
          name={showFavoritesOnly ? 'heart' : 'heart-outline'}
          size={22}
          color={showFavoritesOnly ? '#E53935' : '#757575'}
        />
        {favoritesCount > 0 && (
          <View style={styles.favBadge}>
            <Text style={styles.favBadgeText}>{favoritesCount}</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}
