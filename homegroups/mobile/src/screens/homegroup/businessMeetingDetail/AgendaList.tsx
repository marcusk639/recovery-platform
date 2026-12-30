import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {AgendaItem} from '../../../types/domain/business-meeting';
import {agendaStatusIcon, agendaTypeLabel} from './meetingDetailRules';
import {shared} from './styles';

type Props = {
  items: AgendaItem[];
  isAdmin: boolean;
  onManage: () => void;
};

/** The agenda section's content: numbered items and Manage Agenda. */
export function AgendaList({items, isAdmin, onManage}: Props) {
  return (
    <View>
      {items.length > 0 ? (
        items.map((item, index) => (
          <View key={item.id} style={styles.agendaItem}>
            <View style={styles.agendaItemHeader}>
              <Icon
                name={agendaStatusIcon(item.status)}
                size={20}
                color={item.status === 'completed' ? '#4CAF50' : '#757575'}
              />
              <Text style={styles.agendaItemOrder}>{index + 1}.</Text>
              <Text style={styles.agendaItemTitle}>{item.title}</Text>
            </View>
            <View style={styles.agendaItemMeta}>
              <View style={styles.agendaTypeBadge}>
                <Text style={styles.agendaTypeText}>
                  {agendaTypeLabel(item.type)}
                </Text>
              </View>
              {item.timeAllotted && (
                <Text style={styles.agendaTime}>{item.timeAllotted} min</Text>
              )}
            </View>
            {item.description && (
              <Text style={styles.agendaDescription}>{item.description}</Text>
            )}
            {item.notes && (
              <View style={styles.agendaNotes}>
                <Text style={styles.agendaNotesLabel}>Notes:</Text>
                <Text style={styles.agendaNotesText}>{item.notes}</Text>
              </View>
            )}
          </View>
        ))
      ) : (
        <Text style={shared.emptyText}>No agenda items yet</Text>
      )}
      {isAdmin && (
        <TouchableOpacity style={shared.manageButton} onPress={onManage}>
          <Icon name="playlist-edit" size={20} color="#2196F3" />
          <Text style={shared.manageButtonText}>Manage Agenda</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  agendaItem: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  agendaItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  agendaItemOrder: {
    fontSize: 14,
    fontWeight: '600',
    color: '#757575',
    marginLeft: 8,
    marginRight: 4,
  },
  agendaItemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#212121',
    flex: 1,
  },
  agendaItemMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  agendaTypeBadge: {
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginRight: 8,
  },
  agendaTypeText: {
    fontSize: 12,
    color: '#2196F3',
  },
  agendaTime: {
    fontSize: 12,
    color: '#757575',
  },
  agendaDescription: {
    fontSize: 13,
    color: '#616161',
    marginTop: 4,
  },
  agendaNotes: {
    marginTop: 8,
    padding: 8,
    backgroundColor: '#FFF8E1',
    borderRadius: 4,
  },
  agendaNotesLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FF9800',
    marginBottom: 4,
  },
  agendaNotesText: {
    fontSize: 13,
    color: '#616161',
  },
});
