import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {screenStyles} from './styles';

export function SuccessView({amount}: {amount: string}) {
  return (
    <SafeAreaView style={screenStyles.safeArea}>
      <View style={styles.successContainer}>
        <Icon name="check-circle" size={80} color="#4CAF50" />
        <Text style={styles.successTitle}>Thank You!</Text>
        <Text style={styles.successText}>
          Your donation of ${amount} has been processed successfully.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  successTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#212121',
    marginTop: 16,
    marginBottom: 8,
  },
  successText: {
    fontSize: 16,
    color: '#757575',
    textAlign: 'center',
  },
});
