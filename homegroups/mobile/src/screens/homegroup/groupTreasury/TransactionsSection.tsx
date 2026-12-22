import React from 'react';
import {FlatList, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Transaction} from '../../../types/domain/treasury';
import {formatTransactionAmount, transactionColor} from './treasuryRules';

type RowProps = {
  item: Transaction;
  canEdit: boolean;
  onPress: (transaction: Transaction) => void;
};

function TransactionRow({item, canEdit, onPress}: RowProps) {
  return (
    <TouchableOpacity
      style={styles.transactionItem}
      testID={`transaction-item-${item.id}`}
      onPress={() => onPress(item)}
      disabled={!canEdit}
      activeOpacity={canEdit ? 0.7 : 1}>
      <View style={styles.transactionHeader}>
        <Text style={styles.transactionDate}>
          {item.createdAt?.toLocaleDateString()}
        </Text>
        <Text
          style={[
            styles.transactionAmount,
            {color: transactionColor(item.type)},
          ]}>
          {formatTransactionAmount(item)}
        </Text>
      </View>
      <Text style={styles.transactionCategory}>{item.category}</Text>
      <Text style={styles.transactionDescription}>{item.description}</Text>
    </TouchableOpacity>
  );
}

function EmptyTransactions({
  canManage,
  onAdd,
}: Omit<Props, 'transactions' | 'onPressItem'>) {
  return (
    <View style={styles.emptyContainer} testID="treasury-no-transactions">
      <Icon
        name="cash-multiple"
        size={64}
        color="#BBDEFB"
        style={styles.emptyIcon}
      />
      <Text style={styles.emptyTitle}>No Transactions Yet</Text>
      <Text style={styles.emptyText}>
        {canManage
          ? "Start tracking your group's finances by adding a new transaction."
          : 'No transactions have been recorded for this group yet.'}
      </Text>
      {canManage && (
        <TouchableOpacity style={styles.addButton} onPress={onAdd}>
          <Text style={styles.addButtonText}>Add Transaction</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

type Props = {
  transactions: Transaction[];
  canManage: boolean;
  onPressItem: (transaction: Transaction) => void;
  onAdd: () => void;
};

/** Every transaction in store order (the screen does not sort or filter). */
export function TransactionsSection(props: Props) {
  const {transactions, canManage, onPressItem} = props;
  return (
    <View style={styles.transactionsContainer}>
      <Text style={styles.sectionTitle}>Recent Transactions</Text>
      {transactions.length > 0 ? (
        <FlatList
          data={transactions}
          renderItem={({item}) => (
            <TransactionRow
              item={item}
              canEdit={canManage}
              onPress={onPressItem}
            />
          )}
          keyExtractor={item => item.id}
          scrollEnabled={false}
          testID="treasury-transactions-list"
        />
      ) : (
        <EmptyTransactions canManage={canManage} onAdd={props.onAdd} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  transactionsContainer: {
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
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 16,
  },
  transactionItem: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  transactionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  transactionDate: {
    fontSize: 14,
    color: '#757575',
  },
  transactionAmount: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  transactionCategory: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  transactionDescription: {
    fontSize: 14,
    color: '#757575',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    marginTop: 16,
  },
  emptyIcon: {
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#757575',
    textAlign: 'center',
    marginBottom: 16,
  },
  addButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 4,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
});
