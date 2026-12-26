import React from 'react';
import {Animated, StyleSheet, Text, View} from 'react-native';
import {MILESTONES} from './milestones';
import {hasNextMilestone} from './sobrietyTrackerRules';

type Props = {
  days: number;
  currentIndex: number;
  nextIndex: number;
  progressAnim: Animated.Value;
};

/** The bar from the current milestone to the next, and the days to go. */
export function ProgressCard({
  days,
  currentIndex,
  nextIndex,
  progressAnim,
}: Props) {
  const hasNext = hasNextMilestone(currentIndex);
  const widthStyle = {
    width: progressAnim.interpolate({
      inputRange: [0, 1],
      outputRange: ['0%', '100%'],
    }),
  };

  return (
    <View style={styles.progressSection} testID="sobriety-progress-section">
      <Text style={styles.progressTitle}>Progress to Next Milestone</Text>
      <View style={styles.progressBarContainer}>
        <Animated.View style={[styles.progressBar, widthStyle]} />
      </View>
      <View style={styles.progressLabels}>
        <Text style={styles.progressLabelStart}>
          {MILESTONES[currentIndex].label}
        </Text>
        <Text style={styles.progressLabelEnd}>
          {hasNext ? MILESTONES[nextIndex].label : 'Beyond!'}
        </Text>
      </View>
      {hasNext && (
        <Text style={styles.daysToGo} testID="sobriety-days-to-go">
          {MILESTONES[nextIndex].days - days} days to go!
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  progressSection: {
    marginHorizontal: 16,
    marginBottom: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  progressTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 12,
  },
  progressBarContainer: {
    height: 12,
    backgroundColor: '#E0E0E0',
    borderRadius: 6,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    backgroundColor: '#4CAF50',
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  progressLabelStart: {
    fontSize: 12,
    color: '#757575',
  },
  progressLabelEnd: {
    fontSize: 12,
    color: '#757575',
  },
  daysToGo: {
    fontSize: 14,
    fontWeight: '500',
    color: '#2196F3',
    textAlign: 'center',
    marginTop: 12,
  },
});
