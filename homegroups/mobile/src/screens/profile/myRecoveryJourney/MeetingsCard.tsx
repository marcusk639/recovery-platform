import React from 'react';
import {View, Text, TouchableOpacity, Dimensions} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {
  VictoryChart,
  VictoryBar,
  VictoryAxis,
  VictoryTheme,
} from 'victory-native';
import {JourneyData, formatMonthShort} from './myRecoveryJourneyRules';
import {styles} from './styles';

const SCREEN_WIDTH = Dimensions.get('window').width;
const CHART_WIDTH = SCREEN_WIDTH - 48;

interface Props {
  meetingsThisYear: number;
  meetingsByMonth: JourneyData['meetingsByMonth'];
  checkInStreak: JourneyData['checkInStreak'];
  onOpenStreak: () => void;
}

/** Meetings this year, the six-month bar chart and the check-in streak. */
const MeetingsCard: React.FC<Props> = ({
  meetingsThisYear,
  meetingsByMonth,
  checkInStreak,
  onOpenStreak,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="calendar-check" size={20} color="#388E3C" />
      <Text style={styles.cardTitle}>Meetings Attended</Text>
    </View>
    <View style={styles.statRow}>
      <View style={styles.statItem}>
        <Text style={styles.statValue}>{meetingsThisYear}</Text>
        <Text style={styles.statLabel}>This year</Text>
      </View>
    </View>

    {meetingsByMonth.some(m => m.count > 0) ? (
      <VictoryChart
        width={CHART_WIDTH}
        height={160}
        theme={VictoryTheme.material}
        domainPadding={{x: 20}}>
        <VictoryAxis
          tickFormat={label => formatMonthShort(label)}
          style={{
            tickLabels: {fontSize: 10, fill: '#757575'},
            grid: {stroke: 'none'},
          }}
        />
        <VictoryAxis
          dependentAxis
          style={{
            tickLabels: {fontSize: 10, fill: '#757575'},
            grid: {stroke: '#F0F0F0'},
          }}
        />
        <VictoryBar
          data={meetingsByMonth.map(m => ({x: m.month, y: m.count}))}
          style={{data: {fill: '#388E3C'}}}
          animate={{duration: 400}}
        />
      </VictoryChart>
    ) : (
      <View style={styles.emptyChart}>
        <Text style={styles.emptyChartText}>
          No meeting attendance data yet.
        </Text>
      </View>
    )}

    <View style={styles.streakRow}>
      <Text style={styles.streakText}>
        Current streak:{' '}
        <Text style={styles.streakValue}>
          {checkInStreak.currentStreak} days
        </Text>
      </Text>
      <Text style={styles.streakText}>
        Longest:{' '}
        <Text style={styles.streakValue}>
          {checkInStreak.longestStreak} days
        </Text>
      </Text>
    </View>

    <TouchableOpacity
      style={styles.seeMoreLink}
      onPress={onOpenStreak}
      testID="check-in-streak-link">
      <Text style={styles.seeMoreText}>View Check-In Streak →</Text>
    </TouchableOpacity>
  </View>
);

export default MeetingsCard;
