import React from 'react';
import {View, Text, TextInput, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MinutesLists} from './useMinutesLists';
import {OUTCOME_OPTIONS, outcomeLabel} from './editMeetingMinutesRules';
import {styles} from './styles';

/** Agenda item cards (title, notes, outcome pills) and Add Agenda Item. */
const AgendaSection: React.FC<{lists: MinutesLists}> = ({lists}) => {
  const {agendaItems, addAgendaItem, updateAgendaItem, removeAgendaItem} =
    lists;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Agenda Items</Text>
      {agendaItems.map((item, idx) => (
        <View key={item.itemId} style={styles.itemCard}>
          <View style={styles.itemCardHeader}>
            <Text style={styles.itemCardLabel}>Item {idx + 1}</Text>
            <TouchableOpacity onPress={() => removeAgendaItem(idx)}>
              <Icon name="close" size={18} color="#9E9E9E" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.textInput}
            value={item.title}
            onChangeText={v => updateAgendaItem(idx, 'title', v)}
            placeholder="Title"
            placeholderTextColor="#9E9E9E"
          />
          <TextInput
            style={[styles.textInput, styles.textAreaInput]}
            value={item.notes}
            onChangeText={v => updateAgendaItem(idx, 'notes', v)}
            placeholder="Notes..."
            placeholderTextColor="#9E9E9E"
            multiline
          />
          <View style={styles.outcomeRow}>
            {OUTCOME_OPTIONS.map(opt => (
              <TouchableOpacity
                key={opt}
                style={[
                  styles.outcomePill,
                  item.outcome === opt && styles.outcomePillSelected,
                ]}
                onPress={() => updateAgendaItem(idx, 'outcome', opt)}>
                <Text
                  style={[
                    styles.outcomePillText,
                    item.outcome === opt && styles.outcomePillTextSelected,
                  ]}>
                  {outcomeLabel(opt)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
      <TouchableOpacity
        style={styles.addButton}
        onPress={addAgendaItem}
        testID="add-agenda-item-button">
        <Icon
          name="plus"
          size={16}
          color="#2196F3"
          style={styles.addButtonIcon}
        />
        <Text style={styles.addButtonText}>Add Agenda Item</Text>
      </TouchableOpacity>
    </View>
  );
};

export default AgendaSection;
