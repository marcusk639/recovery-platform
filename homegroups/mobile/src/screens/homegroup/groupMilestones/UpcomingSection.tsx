import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getDaysLabel, getDaysUntil, MilestoneDoc} from './groupMilestonesRules';
import {styles} from './styles';

interface Props {
  upcoming: MilestoneDoc[];
  isAdmin: boolean;
  onRecord: (doc: MilestoneDoc) => void;
}

/** Members whose next milestone is close; admins can record a chip from a row. */
const UpcomingSection: React.FC<Props> = ({upcoming, isAdmin, onRecord}) => (
  <View style={styles.section} testID="upcoming-milestones-section">
    <View style={styles.sectionHeader}>
      <Icon name="calendar-star" size={20} color="#C9A84C" />
      <Text style={styles.sectionTitle}>Upcoming Milestones</Text>
    </View>

    {upcoming.length === 0 ? (
      <Text style={styles.emptyText}>No milestones in the next 30 days</Text>
    ) : (
      upcoming.map(doc => {
        const daysUntil = doc.nextMilestoneDate
          ? getDaysUntil(doc.nextMilestoneDate)
          : null;
        return (
          <TouchableOpacity
            key={doc.memberId}
            style={styles.milestoneRow}
            onPress={() => isAdmin && onRecord(doc)}
            disabled={!isAdmin}
            testID={`upcoming-milestone-${doc.memberId}`}>
            <View style={styles.milestoneIcon}>
              <Icon name="medal" size={28} color="#C9A84C" />
            </View>
            <View style={styles.milestoneInfo}>
              <Text style={styles.milestoneName}>{doc.displayName}</Text>
              {doc.nextMilestoneDays !== undefined && (
                <Text style={styles.milestoneDays}>
                  {getDaysLabel(doc.nextMilestoneDays)}
                </Text>
              )}
              {daysUntil !== null && (
                <Text style={styles.milestoneDate}>
                  {daysUntil === 0
                    ? 'Today!'
                    : `In ${daysUntil} day${daysUntil !== 1 ? 's' : ''}`}
                </Text>
              )}
            </View>
            {isAdmin && (
              <View style={styles.recordChip}>
                <Icon name="plus-circle" size={20} color="#C9A84C" />
                <Text style={styles.recordChipText}>Record</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })
    )}
  </View>
);

export default UpcomingSection;
