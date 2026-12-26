import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

interface Props {
  gratitudeEntriesThisYear: number;
  gratitudeLastEntry: string | null;
  gratitudeHeatmap: boolean[];
  onOpenJournal: () => void;
}

/** Entries this year, the last entry, the 12-week heatmap and the link. */
const GratitudeCard: React.FC<Props> = ({
  gratitudeEntriesThisYear,
  gratitudeLastEntry,
  gratitudeHeatmap,
  onOpenJournal,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="heart" size={20} color="#E91E63" />
      <Text style={styles.cardTitle}>Gratitude Journal</Text>
    </View>
    <View style={styles.statRow}>
      <View style={styles.statItem}>
        <Text style={styles.statValue}>{gratitudeEntriesThisYear}</Text>
        <Text style={styles.statLabel}>Entries this year</Text>
      </View>
      <View style={styles.statItem}>
        <Text style={styles.statValue}>
          {gratitudeLastEntry
            ? gratitudeLastEntry === new Date().toISOString().split('T')[0]
              ? 'today'
              : gratitudeLastEntry
            : 'None'}
        </Text>
        <Text style={styles.statLabel}>Last entry</Text>
      </View>
    </View>

    {/* Calendar heatmap: 12 weeks × 7 days */}
    <View style={styles.heatmapContainer}>
      {Array.from({length: 12}, (_week, week) => (
        <View key={week} style={styles.heatmapColumn}>
          {Array.from({length: 7}, (_day, day) => {
            const idx = week * 7 + day;
            const hasEntry =
              idx < gratitudeHeatmap.length && gratitudeHeatmap[idx];
            return (
              <View
                key={day}
                style={[
                  styles.heatmapCell,
                  hasEntry ? styles.heatmapCellFilled : styles.heatmapCellEmpty,
                ]}
              />
            );
          })}
        </View>
      ))}
    </View>

    <TouchableOpacity
      style={styles.seeMoreLink}
      onPress={onOpenJournal}
      testID="gratitude-journal-link">
      <Text style={styles.seeMoreText}>Open Gratitude Journal →</Text>
    </TouchableOpacity>
  </View>
);

export default GratitudeCard;
