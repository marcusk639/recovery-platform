import React from 'react';
import {View, Text, ScrollView, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {MILESTONES_DAYS, formatSobrietyDate} from './myRecoveryJourneyRules';
import {styles} from './styles';

interface Props {
  sobrietyDays: number;
  sobrietyStartDate: Date | null;
  onOpenTracker: () => void;
}

/** Days sober, the start date, milestone chips and the tracker link. */
const SobrietyCard: React.FC<Props> = ({
  sobrietyDays,
  sobrietyStartDate,
  onOpenTracker,
}) => (
  <View style={[styles.card, styles.sobrietyCard]}>
    <Text style={styles.sobrietyTitle}>My Sobriety</Text>
    <Text style={styles.sobrietyDays}>{sobrietyDays} Days</Text>
    {sobrietyStartDate && (
      <Text style={styles.sobrietySubtext}>
        Sober since {formatSobrietyDate(sobrietyStartDate)}
      </Text>
    )}

    {/* Milestones */}
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.milestonesScroll}>
      {MILESTONES_DAYS.map(m => {
        const achieved = sobrietyDays >= m.days;
        return (
          <View
            key={m.label}
            style={[
              styles.milestoneChip,
              achieved ? styles.milestoneChipDone : styles.milestoneChipPending,
            ]}>
            {achieved && (
              <Icon
                name="check"
                size={12}
                color="#FFFFFF"
                style={styles.milestoneCheck}
              />
            )}
            <Text
              style={[
                styles.milestoneChipText,
                achieved
                  ? styles.milestoneChipTextDone
                  : styles.milestoneChipTextPending,
              ]}>
              {m.label}
            </Text>
          </View>
        );
      })}
    </ScrollView>

    <TouchableOpacity
      style={styles.seeMoreLink}
      onPress={onOpenTracker}
      testID="sobriety-tracker-link">
      <Text style={styles.seeMoreText}>View Sobriety Tracker →</Text>
    </TouchableOpacity>
  </View>
);

export default SobrietyCard;
