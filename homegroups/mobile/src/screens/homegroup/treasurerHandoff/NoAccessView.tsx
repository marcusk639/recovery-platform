import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

interface Props {
  onGoBack: () => void;
}

/** Shown to a member who is neither a treasurer nor part of a handoff. */
export function NoAccessView({onGoBack}: Props) {
  return (
    <View style={styles.noAccessContainer}>
      <Icon name="account-lock" size={64} color="#BDBDBD" />
      <Text style={styles.noAccessTitle}>Not a Treasurer</Text>
      <Text style={styles.noAccessText}>
        Only current treasurers can initiate a role transfer.
      </Text>
      <TouchableOpacity style={styles.backButton} onPress={onGoBack}>
        <Text style={styles.backButtonText}>Go Back</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  noAccessContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  noAccessTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
    marginTop: 16,
  },
  noAccessText: {
    fontSize: 14,
    color: '#757575',
    textAlign: 'center',
    marginTop: 8,
  },
  backButton: {
    marginTop: 24,
    paddingVertical: 12,
    paddingHorizontal: 32,
    backgroundColor: '#2196F3',
    borderRadius: 8,
  },
  backButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
