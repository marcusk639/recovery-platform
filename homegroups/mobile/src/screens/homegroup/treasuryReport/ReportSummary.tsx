import React from 'react';
import {View, Text} from 'react-native';

import type {ReportData} from './useTreasuryReport';
import {formatCurrency} from './treasuryReportRules';
import {styles} from './styles';

/** Balances, totals, prudent reserve and available funds. */
export const ReportSummary: React.FC<{report: ReportData}> = ({report}) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle}>Summary</Text>
    <View style={styles.summaryGrid}>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Starting Balance</Text>
        <Text style={styles.summaryValue}>
          {formatCurrency(report.startingBalance)}
        </Text>
      </View>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Ending Balance</Text>
        <Text style={styles.summaryValue}>
          {formatCurrency(report.endingBalance)}
        </Text>
      </View>
    </View>
    <View style={styles.summaryGrid}>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Total Income</Text>
        <Text style={[styles.summaryValue, styles.incomeText]}>
          +{formatCurrency(report.totalIncome)}
        </Text>
      </View>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Total Expenses</Text>
        <Text style={[styles.summaryValue, styles.expenseText]}>
          -{formatCurrency(report.totalExpenses)}
        </Text>
      </View>
    </View>
    <View style={styles.divider} />
    <View style={styles.summaryGrid}>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Prudent Reserve</Text>
        <Text style={styles.summaryValue}>
          {formatCurrency(report.prudentReserve)}
        </Text>
      </View>
      <View style={styles.summaryItem}>
        <Text style={styles.summaryLabel}>Available Funds</Text>
        <Text
          style={[
            styles.summaryValue,
            report.endingBalance - report.prudentReserve >= 0
              ? styles.incomeText
              : styles.expenseText,
          ]}>
          {formatCurrency(report.endingBalance - report.prudentReserve)}
        </Text>
      </View>
    </View>
  </View>
);
