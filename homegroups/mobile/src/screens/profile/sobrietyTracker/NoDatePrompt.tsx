import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

/** Shown in place of the tracker until the member sets a sobriety date. */
export function NoDatePrompt({onGoToProfile}: {onGoToProfile: () => void}) {
  return (
    <View style={styles.noDateContainer}>
      <Icon name="calendar-question" size={80} color="#BBDEFB" />
      <Text style={styles.noDateTitle}>No Sobriety Date Set</Text>
      <Text style={styles.noDateText}>
        Add your sobriety date in your profile to start tracking your progress
        and unlocking achievements.
      </Text>
      <TouchableOpacity style={styles.setDateButton} onPress={onGoToProfile}>
        <Text style={styles.setDateButtonText}>Go to Profile</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  noDateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  noDateTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#212121',
    marginTop: 16,
    marginBottom: 8,
  },
  noDateText: {
    fontSize: 16,
    color: '#757575',
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 24,
  },
  setDateButton: {
    backgroundColor: '#2196F3',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  setDateButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '500',
  },
});
