import React from 'react';
import {View, Text} from 'react-native';

import {formatCurrency, positiveCategoryEntries} from './treasuryReportRules';
import {styles} from './styles';

/** One breakdown's rows (positive categories only), or its empty text. */
export function renderCategoryBreakdown(
  categories: {[key: string]: number} | undefined,
  type: 'income' | 'expense',
) {
  const entries = positiveCategoryEntries(categories);

  if (entries.length === 0) {
    return (
      <Text style={styles.noDataText}>
        No {type === 'income' ? 'income' : 'expenses'} this period
      </Text>
    );
  }

  return entries.map(([category, amount]) => (
    <View key={category} style={styles.categoryRow}>
      <Text style={styles.categoryName}>{category}</Text>
      <Text
        style={[
          styles.categoryAmount,
          type === 'income' ? styles.incomeText : styles.expenseText,
        ]}>
        {formatCurrency(amount as number)}
      </Text>
    </View>
  ));
}
