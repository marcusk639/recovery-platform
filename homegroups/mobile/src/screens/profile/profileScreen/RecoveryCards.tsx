import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons/static';
import {calculateSobrietyTime} from './profileRules';
import {styles as shared} from './styles';

/** V4.3 My Recovery Journey card. The screen gates it behind its flag. */
export function RecoveryJourneyCard({onPress}: {onPress: () => void}) {
  return (
    <TouchableOpacity
      style={[shared.section, styles.journeyCard]}
      onPress={onPress}
      testID="profile-recovery-journey-button">
      <View style={styles.row}>
        <View style={styles.journeyIcon}>
          <Icon name="map-outline" size={28} color="#FFFFFF" />
        </View>
        <View style={styles.fill}>
          <Text style={styles.journeyTitle}>My Recovery Journey</Text>
          <Text style={styles.journeySubtitle}>
            Sobriety, meetings, steps & gratitude in one place
          </Text>
        </View>
        <Icon name="chevron-forward" size={24} color="#1976D2" />
      </View>
    </TouchableOpacity>
  );
}

type TrackerProps = {sobrietyStartDate: string; onPress: () => void};

/** Sober time with a link to the milestones screen. */
export function SobrietyTrackerCard({
  sobrietyStartDate,
  onPress,
}: TrackerProps) {
  return (
    <TouchableOpacity
      style={[shared.section, styles.sobrietyTrackerCard]}
      onPress={onPress}
      testID="profile-sobriety-tracker-button">
      <View style={styles.sobrietyTrackerContent}>
        <View style={styles.sobrietyTrackerIconContainer}>
          <Icon name="medal-outline" size={36} color="#FFB300" />
        </View>
        <View style={styles.fill}>
          <Text style={styles.sobrietyTrackerTitle}>Sobriety Journey</Text>
          <Text style={styles.sobrietyTrackerTimeValue}>
            {calculateSobrietyTime(sobrietyStartDate)}
          </Text>
          <Text style={styles.sobrietyTrackerSubtitle}>
            View milestones & progress
          </Text>
        </View>
        <Icon name="chevron-forward" size={28} color="#BDBDBD" />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  fill: {flex: 1},
  journeyCard: {backgroundColor: '#E3F2FD', marginBottom: 0},
  journeyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1976D2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  journeyTitle: {fontSize: 16, fontWeight: '700', color: '#1565C0'},
  journeySubtitle: {fontSize: 12, color: '#1976D2', marginTop: 2},
  sobrietyTrackerCard: {
    paddingVertical: 20,
    paddingHorizontal: 16,
    marginTop: 12,
    marginBottom: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  sobrietyTrackerContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sobrietyTrackerIconContainer: {
    backgroundColor: '#FFF8E1',
    borderRadius: 25,
    padding: 10,
    marginRight: 16,
  },
  sobrietyTrackerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 4,
  },
  sobrietyTrackerTimeValue: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2196F3',
    marginBottom: 4,
  },
  sobrietyTrackerSubtitle: {
    fontSize: 14,
    color: '#757575',
  },
});
