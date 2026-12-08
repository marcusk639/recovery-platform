import {useState} from 'react';
import type {Transaction} from '../../../types/domain/treasury';

/**
 * Which transaction the edit modal shows. Only a user who can manage the
 * treasury can open it; closing it refetches the list so it matches
 * Firestore (the modal refreshes the treasury stats itself on save).
 */
export function useTransactionEditor(
  canEdit: boolean,
  refetchTransactions: () => void,
) {
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [visible, setVisible] = useState(false);

  const select = (transaction: Transaction) => {
    if (canEdit) {
      setSelected(transaction);
      setVisible(true);
    }
  };

  const close = () => {
    setVisible(false);
    setSelected(null);
    refetchTransactions();
  };

  return {selected, visible, select, close};
}
