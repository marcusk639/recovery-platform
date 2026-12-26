import React from 'react';
import {Dimensions, ScrollView, StyleSheet, Text, View} from 'react-native';
import type {ScrollViewInstance} from 'react-native';
import {Medallion} from './Medallion';
import {MILESTONES} from './milestones';
import type {MilestoneConfig} from './milestones';
import {hasNextMilestone} from './sobrietyTrackerRules';

const WINDOW_WIDTH = Dimensions.get('window').width;

type Props = {
  days: number;
  currentIndex: number;
  nextIndex: number;
  newMilestone: MilestoneConfig | null;
  scrollViewRef: React.RefObject<ScrollViewInstance | null>;
  onMilestonePress: (index: number) => void;
};

/** The medallion row and, until the last is reached, the next milestone. */
export function MilestoneSection({
  days,
  currentIndex,
  nextIndex,
  newMilestone,
  scrollViewRef,
  onMilestonePress,
}: Props) {
  const next = MILESTONES[nextIndex];

  return (
    <View style={styles.milestoneSection}>
      <Text style={styles.milestoneTitle}>Your Sobriety Medallions</Text>
      <Text style={styles.milestoneSubtitle}>
        Earn medallions as you reach important milestones
      </Text>

      <ScrollView
        horizontal
        ref={scrollViewRef}
        testID="sobriety-medallion-scrollview"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.medallionsScrollContent}
        snapToInterval={WINDOW_WIDTH * 0.5}
        decelerationRate="fast">
        {MILESTONES.map((milestone, index) => (
          <Medallion
            key={milestone.key}
            milestone={milestone}
            isEarned={days >= milestone.days}
            isCurrent={index === currentIndex}
            isNewlyEarned={newMilestone?.key === milestone.key}
            onPress={() => onMilestonePress(index)}
          />
        ))}
      </ScrollView>

      {hasNextMilestone(currentIndex) && (
        <View style={styles.nextMilestoneInfo}>
          <Text style={styles.nextMilestoneTitle}>Next Milestone</Text>
          <Text style={styles.nextMilestoneText}>
            {next.label} - {next.days} days
          </Text>
          <Text style={styles.nextMilestoneDesc}>{next.description}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  milestoneSection: {
    marginHorizontal: 16,
    marginBottom: 24,
  },
  milestoneTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  milestoneSubtitle: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 16,
  },
  medallionsScrollContent: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  nextMilestoneInfo: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  nextMilestoneTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 8,
  },
  nextMilestoneText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#2196F3',
    marginBottom: 8,
  },
  nextMilestoneDesc: {
    fontSize: 14,
    color: '#757575',
    fontStyle: 'italic',
  },
});
