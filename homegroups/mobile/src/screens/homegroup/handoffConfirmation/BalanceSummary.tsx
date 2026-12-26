import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format} from 'date-fns';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';
import {formatCurrency} from './handoffConfirmationRules';
import {sectionStyles} from './styles';

type Props = {
  handoff: TreasurerHandoff;
  currentStats: {balance: number} | undefined;
  balanceChange: number;
};

/** Balance at initiation vs today, and the change between them. */
export function BalanceSummary({handoff, currentStats, balanceChange}: Props) {
  return (
    <View style={sectionStyles.section}>
      <Text style={sectionStyles.sectionTitle}>Balance Summary</Text>
      <View style={styles.balanceComparison}>
        <View style={styles.balanceColumn}>
          <Text style={styles.balanceColumnTitle}>At Initiation</Text>
          <Text style={styles.balanceColumnValue}>
            {formatCurrency(handoff.balanceAtHandoff)}
          </Text>
          <Text style={styles.balanceColumnDate}>
            {format(new Date(handoff.createdAt), 'MMM d')}
          </Text>
        </View>
        <View style={styles.balanceArrow}>
          <Icon name="arrow-right" size={24} color="#757575" />
        </View>
        <View style={styles.balanceColumn}>
          <Text style={styles.balanceColumnTitle}>Current</Text>
          <Text style={styles.balanceColumnValue}>
            {formatCurrency(currentStats?.balance || 0)}
          </Text>
          <Text style={styles.balanceColumnDate}>Today</Text>
        </View>
      </View>
      {balanceChange !== 0 && (
        <View
          style={[
            styles.balanceChangeBanner,
            balanceChange > 0
              ? styles.balanceChangePositive
              : styles.balanceChangeNegative,
          ]}>
          <Icon
            name={balanceChange > 0 ? 'trending-up' : 'trending-down'}
            size={16}
            color={balanceChange > 0 ? '#2E7D32' : '#C62828'}
          />
          <Text
            style={[
              styles.balanceChangeText,
              balanceChange > 0
                ? styles.balanceChangeTextPositive
                : styles.balanceChangeTextNegative,
            ]}>
            {balanceChange > 0 ? '+' : ''}
            {formatCurrency(balanceChange)} since handoff initiated
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  balanceComparison: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 16,
  },
  balanceColumn: {
    alignItems: 'center',
    flex: 1,
  },
  balanceColumnTitle: {
    fontSize: 12,
    color: '#757575',
    marginBottom: 4,
  },
  balanceColumnValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#212121',
  },
  balanceColumnDate: {
    fontSize: 11,
    color: '#9E9E9E',
    marginTop: 4,
  },
  balanceArrow: {
    paddingHorizontal: 12,
  },
  balanceChangeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    padding: 10,
    borderRadius: 8,
  },
  balanceChangePositive: {
    backgroundColor: '#E8F5E9',
  },
  balanceChangeNegative: {
    backgroundColor: '#FFEBEE',
  },
  balanceChangeText: {
    fontSize: 13,
    marginLeft: 8,
  },
  balanceChangeTextPositive: {
    color: '#2E7D32',
  },
  balanceChangeTextNegative: {
    color: '#C62828',
  },
});
