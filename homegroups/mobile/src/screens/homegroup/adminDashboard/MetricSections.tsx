import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupDashboardMetrics} from '../../../types/domain/dashboard';
import {formatCurrency, formatPercent} from './adminDashboardRules';
import {styles} from './styles';

type Props = {metrics: GroupDashboardMetrics};

/** Message and announcement counts. */
export function ActivitySection({metrics}: Props) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="chart-line" size={20} color="#1976D2" />
        <Text style={styles.sectionTitle}>Activity</Text>
      </View>
      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{metrics.messageCount}</Text>
          <Text style={styles.metricLabel}>Messages</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{metrics.announcementCount}</Text>
          <Text style={styles.metricLabel}>Announcements</Text>
        </View>
      </View>
    </View>
  );
}

/** Member totals, joins and leaves, and the engagement rate. */
export function MembersSection({metrics}: Props) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="account-group" size={20} color="#388E3C" />
        <Text style={styles.sectionTitle}>Members</Text>
      </View>
      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{metrics.totalMembers}</Text>
          <Text style={styles.metricLabel}>Total</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{metrics.activeMembers}</Text>
          <Text style={styles.metricLabel}>Active</Text>
        </View>
      </View>
      <View style={styles.metricsRow}>
        <View style={[styles.metricCard, styles.metricCardGreen]}>
          <Text style={[styles.metricValue, styles.metricValueGreen]}>
            +{metrics.newMembers}
          </Text>
          <Text style={styles.metricLabel}>Joined</Text>
        </View>
        <View style={[styles.metricCard, styles.metricCardRed]}>
          <Text style={[styles.metricValue, styles.metricValueRed]}>
            -{metrics.membersLeft}
          </Text>
          <Text style={styles.metricLabel}>Left</Text>
        </View>
      </View>
      {metrics.memberEngagementRate !== undefined && (
        <View style={styles.singleMetricRow}>
          <Text style={styles.metricLabel}>Engagement Rate</Text>
          <Text style={styles.metricValueInline}>
            {formatPercent(metrics.memberEngagementRate)}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Balance, the period's income and expenses, and the transaction count. */
export function TreasurySection({metrics}: Props) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="currency-usd" size={20} color="#F57C00" />
        <Text style={styles.sectionTitle}>Treasury</Text>
      </View>
      <View style={styles.treasuryBalanceContainer}>
        <Text style={styles.treasuryBalanceLabel}>Current Balance</Text>
        <Text style={styles.treasuryBalanceValue}>
          {formatCurrency(metrics.treasuryBalance)}
        </Text>
      </View>
      <View style={styles.metricsRow}>
        <View style={[styles.metricCard, styles.metricCardGreen]}>
          <Text style={[styles.metricValue, styles.metricValueGreen]}>
            {formatCurrency(metrics.periodIncome)}
          </Text>
          <Text style={styles.metricLabel}>Income</Text>
        </View>
        <View style={[styles.metricCard, styles.metricCardRed]}>
          <Text style={[styles.metricValue, styles.metricValueRed]}>
            {formatCurrency(metrics.periodExpenses)}
          </Text>
          <Text style={styles.metricLabel}>Expenses</Text>
        </View>
      </View>
      <View style={styles.singleMetricRow}>
        <Text style={styles.metricLabel}>Transactions</Text>
        <Text style={styles.metricValueInline}>{metrics.transactionCount}</Text>
      </View>
    </View>
  );
}

/** Meetings held and cancelled, and attendance. */
export function MeetingsSection({metrics}: Props) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="calendar-check" size={20} color="#7B1FA2" />
        <Text style={styles.sectionTitle}>Meetings</Text>
      </View>
      <View style={styles.metricsRow}>
        <View style={[styles.metricCard, styles.metricCardGreen]}>
          <Text style={[styles.metricValue, styles.metricValueGreen]}>
            {metrics.meetingsHeld}
          </Text>
          <Text style={styles.metricLabel}>Held</Text>
        </View>
        <View style={[styles.metricCard, styles.metricCardRed]}>
          <Text style={[styles.metricValue, styles.metricValueRed]}>
            {metrics.meetingsCancelled}
          </Text>
          <Text style={styles.metricLabel}>Cancelled</Text>
        </View>
      </View>
      {metrics.averageAttendance !== undefined && (
        <View style={styles.singleMetricRow}>
          <Text style={styles.metricLabel}>Avg Attendance</Text>
          <Text style={styles.metricValueInline}>
            {metrics.averageAttendance}
          </Text>
        </View>
      )}
      <View style={styles.singleMetricRow}>
        <Text style={styles.metricLabel}>Total Attendance</Text>
        <Text style={styles.metricValueInline}>{metrics.totalAttendance}</Text>
      </View>
    </View>
  );
}
