import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {GradientFallback} from './placeholders';

type Props = {
  days: number;
  hours: number;
  minutes: number;
  sobrietyStartDate: string;
};

/** The big day count, the leftover hours and minutes, and the start date. */
export function CounterCard({days, hours, minutes, sobrietyStartDate}: Props) {
  return (
    <View style={styles.counterContainer} testID="sobriety-counter-section">
      <GradientFallback
        colors={['#2196F3', '#3949AB']}
        style={styles.counterGradient}>
        <Text style={styles.counterLabel}>Your Sobriety</Text>
        <Text style={styles.counterValue} testID="sobriety-days-count">
          {days}
        </Text>
        <Text style={styles.counterUnit}>Days</Text>
        <Text style={styles.counterDetail}>
          {hours} hours, {minutes} minutes
        </Text>
        <Text style={styles.sobrietyDate}>
          Since {new Date(sobrietyStartDate).toLocaleDateString()}
        </Text>
      </GradientFallback>
    </View>
  );
}

const styles = StyleSheet.create({
  counterContainer: {
    margin: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
  },
  counterGradient: {
    borderRadius: 8,
    padding: 20,
    alignItems: 'center',
  },
  counterLabel: {
    fontSize: 16,
    color: '#FFFFFF',
    marginBottom: 8,
  },
  counterValue: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  counterUnit: {
    fontSize: 20,
    color: '#FFFFFF',
    opacity: 0.9,
    marginBottom: 8,
  },
  counterDetail: {
    fontSize: 14,
    color: '#FFFFFF',
    opacity: 0.8,
    marginBottom: 4,
  },
  sobrietyDate: {
    fontSize: 14,
    color: '#FFFFFF',
    opacity: 0.8,
  },
});
