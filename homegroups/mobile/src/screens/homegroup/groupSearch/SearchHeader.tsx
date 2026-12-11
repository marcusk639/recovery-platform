import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {retryStyles} from './retryStyles';

type Props = {
  subtitle: string;
  /** Shown in a banner with a Search Location button when set. */
  bannerError: string | null;
  onSearchLocation: () => void;
};

export function SearchHeader({subtitle, bannerError, onSearchLocation}: Props) {
  return (
    <>
      <View style={styles.headerContainer}>
        <Text style={styles.headerTitle}>Find Groups</Text>
        <Text style={styles.headerSubtitle}>{subtitle}</Text>
      </View>

      {bannerError && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{bannerError}</Text>
          <TouchableOpacity
            style={retryStyles.retryButton}
            onPress={onSearchLocation}>
            <Text style={retryStyles.retryButtonText}>Search Location</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  headerContainer: {
    padding: 16,
    backgroundColor: '#2196F3',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  errorContainer: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FF0000',
    borderRadius: 8,
    marginBottom: 16,
    marginHorizontal: 16,
  },
  errorText: {
    color: '#FF0000',
    fontSize: 16,
    marginBottom: 16,
  },
});
