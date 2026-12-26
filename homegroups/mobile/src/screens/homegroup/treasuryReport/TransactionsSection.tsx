import React from 'react';
import {View, Text} from 'react-native';

import type {Transaction} from '../../../types/domain/treasury';
import {TransactionItem} from './TransactionItem';
import {sortByCreatedAt} from './treasuryReportRules';
import {styles} from './styles';

/** The report's transactions, oldest first, or the empty text. */
export const TransactionsSection: React.FC<{transactions: Transaction[]}> = ({
  transactions,
}) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle}>
      Transactions ({transactions.length})
    </Text>
    {transactions.length > 0 ? (
      sortByCreatedAt(transactions).map((tx, index) => (
        <TransactionItem key={tx.id || index} tx={tx} />
      ))
    ) : (
      <Text style={styles.noDataText}>No transactions during this period</Text>
    )}
  </View>
);
