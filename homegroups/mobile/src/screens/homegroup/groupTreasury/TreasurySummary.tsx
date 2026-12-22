import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {TreasuryStats} from '../../../types/domain/treasury';
import {EXPENSE_COLOR, formatMoney, INCOME_COLOR} from './treasuryRules';

type SummaryStats = Pick<
  TreasuryStats,
  | 'balance'
  | 'prudentReserve'
  | 'monthlyIncome'
  | 'monthlyExpenses'
  | 'lastUpdated'
>;

type Props = {
  stats: SummaryStats;
  canEditReserve: boolean;
  onEditReserve: () => void;
};

function Figure({
  label,
  amount,
  color,
}: {
  label: string;
  amount: number;
  color?: string;
}) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text
        style={color ? [styles.summaryValue, {color}] : styles.summaryValue}>
        {formatMoney(amount)}
      </Text>
    </View>
  );
}

export function TreasurySummary({stats, canEditReserve, onEditReserve}: Props) {
  return (
    <View style={styles.summaryContainer} testID="treasury-summary-section">
      <View style={styles.summaryRow}>
        <Figure label="Current Balance" amount={stats.balance} />
        <View style={styles.summaryItem}>
          <View style={styles.reserveLabelRow}>
            <Text style={styles.summaryLabel}>Prudent Reserve</Text>
            {canEditReserve && (
              <TouchableOpacity
                onPress={onEditReserve}
                style={styles.editReserveButton}
                testID="edit-prudent-reserve-button">
                <Icon name="pencil" size={14} color="#1976D2" />
              </TouchableOpacity>
            )}
          </View>
          <Text style={styles.summaryValue}>
            {formatMoney(stats.prudentReserve)}
          </Text>
        </View>
      </View>
      <View style={styles.summaryRow}>
        <Figure
          label="Monthly Income"
          amount={stats.monthlyIncome}
          color={INCOME_COLOR}
        />
        <Figure
          label="Monthly Expenses"
          amount={stats.monthlyExpenses}
          color={EXPENSE_COLOR}
        />
      </View>
      <Text style={styles.lastUpdated}>
        Last updated: {stats.lastUpdated.toLocaleDateString()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryContainer: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    margin: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 4,
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
  },
  lastUpdated: {
    fontSize: 12,
    color: '#9E9E9E',
    textAlign: 'center',
    marginTop: 8,
  },
  reserveLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editReserveButton: {
    marginLeft: 6,
    padding: 4,
  },
});
