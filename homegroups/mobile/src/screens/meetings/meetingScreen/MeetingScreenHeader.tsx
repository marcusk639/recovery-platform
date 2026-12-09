import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

export function MeetingScreenHeader({subtitle}: {subtitle: string}) {
  return (
    <View style={styles.headerContainer}>
      <Text style={styles.headerTitle}>Find Meetings</Text>
      <Text style={styles.headerSubtitle}>{subtitle}</Text>
    </View>
  );
}

type BannerProps = {message: string; onSearchLocation: () => void};

/** Shown when the device location failed and none is known. */
export function LocationErrorBanner({message, onSearchLocation}: BannerProps) {
  return (
    <View style={styles.errorContainer}>
      <Text style={styles.errorText}>{message}</Text>
      <TouchableOpacity style={styles.retryButton} onPress={onSearchLocation}>
        <Text style={styles.retryButtonText}>Search Location</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  headerContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    backgroundColor: '#2196F3',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 15,
    color: 'rgba(255, 255, 255, 0.85)',
  },
  errorContainer: {
    backgroundColor: '#FFEBEE',
    padding: 12,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  errorText: {
    color: '#D32F2F',
    flex: 1,
    marginRight: 8,
    fontSize: 14,
  },
  retryButton: {
    backgroundColor: '#FFCDD2',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 16,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryButtonText: {
    color: '#D32F2F',
    fontWeight: '600',
    fontSize: 14,
  },
});
