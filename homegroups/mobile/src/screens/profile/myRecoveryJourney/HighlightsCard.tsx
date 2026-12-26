import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

interface Props {
  longestStreak: number;
  currentStep: number;
  totalSteps: number;
  gratitudeEntriesThisYear: number;
}

/** Longest streak, steps completed and gratitude entries this year. */
const HighlightsCard: React.FC<Props> = ({
  longestStreak,
  currentStep,
  totalSteps,
  gratitudeEntriesThisYear,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="trophy" size={20} color="#FFA000" />
      <Text style={styles.cardTitle}>Recovery Highlights</Text>
    </View>
    <View style={styles.highlightItem}>
      <Icon name="trophy-outline" size={24} color="#FFA000" />
      <Text style={styles.highlightText}>
        Longest streak:{' '}
        <Text style={styles.highlightValue}>{longestStreak} days</Text>
      </Text>
    </View>
    <View style={styles.highlightItem}>
      <Icon name="star-outline" size={24} color="#7B1FA2" />
      <Text style={styles.highlightText}>
        Steps completed:{' '}
        <Text style={styles.highlightValue}>
          {Math.max(0, currentStep - 1)} of {totalSteps}
        </Text>
      </Text>
    </View>
    <View style={styles.highlightItem}>
      <Icon name="heart-outline" size={24} color="#E91E63" />
      <Text style={styles.highlightText}>
        Gratitude entries:{' '}
        <Text style={styles.highlightValue}>
          {gratitudeEntriesThisYear} this year
        </Text>
      </Text>
    </View>
  </View>
);

export default HighlightsCard;
