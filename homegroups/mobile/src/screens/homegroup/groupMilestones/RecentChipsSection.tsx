import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {formatDate, getDaysLabel, RecentRecord} from './groupMilestonesRules';
import {styles} from './styles';

interface Props {
  recent: RecentRecord[];
}

/** Chips recorded lately, in the order the server sends them. */
const RecentChipsSection: React.FC<Props> = ({recent}) => (
  <View style={styles.section} testID="recent-chips-section">
    <View style={styles.sectionHeader}>
      <Icon name="history" size={20} color="#2196F3" />
      <Text style={styles.sectionTitle}>Recent Chips</Text>
    </View>

    {recent.length === 0 ? (
      <Text style={styles.emptyText}>No chips recorded yet</Text>
    ) : (
      recent.map((record, idx) => (
        <View
          key={`${record.memberId}-${record.chipGivenAt}-${idx}`}
          style={styles.recentRow}
          testID={`recent-chip-${idx}`}>
          <View style={styles.recentIcon}>
            <Text style={styles.recentIconText}>🏅</Text>
          </View>
          <View style={styles.recentInfo}>
            <Text style={styles.recentName}>
              {record.displayName} — {getDaysLabel(record.days)}
            </Text>
            <Text style={styles.recentDate}>
              {formatDate(record.chipGivenAt)}
            </Text>
            {record.notes && (
              <Text style={styles.recentNotes}>{record.notes}</Text>
            )}
          </View>
        </View>
      ))
    )}
  </View>
);

export default RecentChipsSection;
