import {Alert} from 'react-native';

import {useAppDispatch} from '../../../store';
import {
  removeAgendaItem,
  reorderAgendaItems,
} from '../../../store/slices/businessMeetingsSlice';
import type {AgendaItem} from '../../../types/domain/business-meeting';
import {swappedOrders} from './manageAgendaRules';

/** Deleting (after a confirm alert) and moving agenda items up or down. */
export function useAgendaItemActions(
  meetingId: string,
  agendaItems: AgendaItem[],
) {
  const dispatch = useAppDispatch();

  const handleDelete = (item: AgendaItem) => {
    Alert.alert(
      'Delete Item',
      `Are you sure you want to delete "${item.title}"?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await dispatch(
                removeAgendaItem({meetingId, itemId: item.id}),
              ).unwrap();
            } catch {
              Alert.alert('Error', 'Failed to delete agenda item.');
            }
          },
        },
      ],
    );
  };

  const handleMoveUp = async (index: number) => {
    if (index === 0) return;

    const itemOrders = swappedOrders(agendaItems, index, index - 1);
    try {
      await dispatch(reorderAgendaItems({meetingId, itemOrders})).unwrap();
    } catch {
      Alert.alert('Error', 'Failed to reorder items.');
    }
  };

  const handleMoveDown = async (index: number) => {
    if (index === agendaItems.length - 1) return;

    const itemOrders = swappedOrders(agendaItems, index, index + 1);
    try {
      await dispatch(reorderAgendaItems({meetingId, itemOrders})).unwrap();
    } catch {
      Alert.alert('Error', 'Failed to reorder items.');
    }
  };

  return {handleDelete, handleMoveUp, handleMoveDown};
}
