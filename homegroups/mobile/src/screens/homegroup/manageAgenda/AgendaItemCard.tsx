import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import type {AgendaItem} from '../../../types/domain/business-meeting';
import {typeColor, typeLabel} from './manageAgendaRules';
import {styles} from './styles';

type Props = {
  item: AgendaItem;
  index: number;
  /** The number of items in the agenda (the last one cannot move down). */
  count: number;
  presenterName: string;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onEdit: (item: AgendaItem) => void;
  onDelete: (item: AgendaItem) => void;
};

/** One agenda card: its number, title, type, minutes, presenter and actions. */
export function AgendaItemCard({
  item,
  index,
  count,
  presenterName,
  onMoveUp,
  onMoveDown,
  onEdit,
  onDelete,
}: Props) {
  return (
    <View style={styles.agendaCard}>
      <View style={styles.cardHeader}>
        <View style={styles.orderContainer}>
          <Text style={styles.orderNumber}>{index + 1}</Text>
        </View>
        <View style={styles.cardContent}>
          <Text style={styles.itemTitle}>{item.title}</Text>
          <View style={styles.itemMeta}>
            <View
              style={[
                styles.typeBadge,
                {backgroundColor: typeColor(item.type)},
              ]}>
              <Text style={styles.typeBadgeText}>{typeLabel(item.type)}</Text>
            </View>
            {item.timeAllotted && (
              <Text style={styles.timeText}>{item.timeAllotted} min</Text>
            )}
          </View>
          <Text style={styles.presenterText}>Presenter: {presenterName}</Text>
        </View>
      </View>

      <View style={styles.cardActions}>
        <View style={styles.reorderButtons}>
          <TouchableOpacity
            style={[styles.reorderButton, index === 0 && styles.disabledButton]}
            onPress={() => onMoveUp(index)}
            disabled={index === 0}>
            <Icon
              name="chevron-up"
              size={24}
              color={index === 0 ? '#BDBDBD' : '#757575'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.reorderButton,
              index === count - 1 && styles.disabledButton,
            ]}
            onPress={() => onMoveDown(index)}
            disabled={index === count - 1}>
            <Icon
              name="chevron-down"
              size={24}
              color={index === count - 1 ? '#BDBDBD' : '#757575'}
            />
          </TouchableOpacity>
        </View>
        <View style={styles.editButtons}>
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => onEdit(item)}>
            <Icon name="pencil" size={20} color="#2196F3" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={() => onDelete(item)}>
            <Icon name="delete" size={20} color="#F44336" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
