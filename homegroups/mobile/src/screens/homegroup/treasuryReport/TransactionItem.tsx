import React from 'react';
import {View, Text} from 'react-native';
import {format} from 'date-fns';

import type {Transaction} from '../../../types/domain/treasury';
import {formatCurrency} from './treasuryReportRules';
import {styles} from './styles';

interface TransactionItemProps {
  tx: Transaction;
}

export const TransactionItem: React.FC<TransactionItemProps> = React.memo(
  ({tx}) => (
    <View style={styles.transactionItem}>
      <View style={styles.transactionLeft}>
        <Text style={styles.transactionDate}>
          {tx.createdAt ? format(tx.createdAt, 'MMM d') : 'N/A'}
        </Text>
        <View style={styles.transactionInfo}>
          <Text style={styles.transactionCategory}>{tx.category}</Text>
          {tx.description && (
            <Text style={styles.transactionDescription} numberOfLines={1}>
              {tx.description}
            </Text>
          )}
        </View>
      </View>
      <Text
        style={[
          styles.transactionAmount,
          tx.type === 'income' ? styles.incomeText : styles.expenseText,
        ]}>
        {tx.type === 'income' ? '+' : '-'}
        {formatCurrency(tx.amount)}
      </Text>
    </View>
  ),
);
