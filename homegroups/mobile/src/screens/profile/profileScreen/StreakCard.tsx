import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import type {StreakData} from './useCheckInStreak';

type Props = {
  streakData: StreakData | null;
  checkingIn: boolean;
  onCheckIn: () => void;
};

/** Current and longest streak, with the daily check-in button. */
export function StreakCard({streakData, checkingIn, onCheckIn}: Props) {
  return (
    <View style={styles.streakCard} testID="profile-streak-card">
      <View style={styles.streakNumbers}>
        <View style={styles.streakItem}>
          <Text style={styles.streakNum}>{streakData?.currentStreak ?? 0}</Text>
          <Text style={styles.streakLabel}>Day Streak</Text>
        </View>
        <View style={styles.streakDivider} />
        <View style={styles.streakItem}>
          <Text style={styles.streakNum}>{streakData?.longestStreak ?? 0}</Text>
          <Text style={styles.streakLabel}>Longest</Text>
        </View>
      </View>
      <TouchableOpacity
        style={[styles.checkInBtn, checkingIn && styles.checkingIn]}
        onPress={onCheckIn}
        disabled={checkingIn}
        testID="profile-check-in-button">
        <Text style={styles.checkInBtnText}>
          {checkingIn ? 'Checking in...' : 'Check In Today'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  streakCard: {
    backgroundColor: '#E3F2FD',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  streakNumbers: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  streakItem: {
    flex: 1,
    alignItems: 'center',
  },
  streakNum: {
    fontSize: 32,
    fontWeight: '700',
    color: '#1565C0',
  },
  streakLabel: {
    fontSize: 12,
    color: '#1565C0',
    marginTop: 2,
  },
  streakDivider: {
    width: 1,
    height: 40,
    backgroundColor: '#90CAF9',
    marginHorizontal: 16,
  },
  checkInBtn: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  checkingIn: {opacity: 0.6},
  checkInBtnText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 15,
  },
});
