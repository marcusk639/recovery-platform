import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {
  energyPercentFor,
  healthPercentFor,
  moneySavedFor,
} from './sobrietyTrackerRules';

/** The Saved, Health and Energy tiles, all derived from the day count. */
export function StatsRow({days}: {days: number}) {
  return (
    <View style={styles.statsContainer} testID="sobriety-stats-section">
      <View style={styles.statItem}>
        <Icon name="cash" size={28} color="#4CAF50" />
        <Text style={styles.statValue}>${moneySavedFor(days).toFixed(0)}</Text>
        <Text style={styles.statLabel}>Saved</Text>
      </View>

      <View style={styles.statItem}>
        <Icon name="heart-pulse" size={28} color="#F44336" />
        <Text style={styles.statValue}>{healthPercentFor(days)}%</Text>
        <Text style={styles.statLabel}>Health</Text>
      </View>

      <View style={styles.statItem}>
        <Icon name="battery-charging" size={28} color="#FF9800" />
        <Text style={styles.statValue}>{energyPercentFor(days)}%</Text>
        <Text style={styles.statLabel}>Energy</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginBottom: 16,
  },
  statItem: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    marginHorizontal: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
    marginTop: 4,
  },
  statLabel: {
    fontSize: 12,
    color: '#757575',
    marginTop: 2,
  },
});
