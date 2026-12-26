import React from 'react';
import {View, Text, TextInput, TouchableOpacity, Switch} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MinutesLists} from './useMinutesLists';
import {VOTE_FIELDS, parseVote, voteLabel} from './editMeetingMinutesRules';
import {styles} from './styles';

/** Decision cards (topic, motion, vote counts, Passed) and Add Decision. */
const DecisionsSection: React.FC<{lists: MinutesLists}> = ({lists}) => {
  const {decisions, addDecision, updateDecision, removeDecision} = lists;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Decisions / Votes</Text>
      {decisions.map((decision, idx) => (
        <View key={idx} style={styles.itemCard}>
          <View style={styles.itemCardHeader}>
            <Text style={styles.itemCardLabel}>Decision {idx + 1}</Text>
            <TouchableOpacity onPress={() => removeDecision(idx)}>
              <Icon name="close" size={18} color="#9E9E9E" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.textInput}
            value={decision.topic}
            onChangeText={v => updateDecision(idx, 'topic', v)}
            placeholder="Topic"
            placeholderTextColor="#9E9E9E"
          />
          <TextInput
            style={[styles.textInput, styles.textAreaInput]}
            value={decision.motionText}
            onChangeText={v => updateDecision(idx, 'motionText', v)}
            placeholder="It was moved by... and seconded by... that..."
            placeholderTextColor="#9E9E9E"
            multiline
          />
          <View style={styles.voteCountRow}>
            {VOTE_FIELDS.map(field => (
              <View key={field} style={styles.voteCountItem}>
                <Text style={styles.voteCountLabel}>{voteLabel(field)}</Text>
                <TextInput
                  style={styles.voteCountInput}
                  value={String(decision[field] || 0)}
                  onChangeText={v => updateDecision(idx, field, parseVote(v))}
                  keyboardType="number-pad"
                />
              </View>
            ))}
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Passed</Text>
            <Switch
              value={decision.passed}
              onValueChange={v => updateDecision(idx, 'passed', v)}
            />
          </View>
        </View>
      ))}
      <TouchableOpacity
        style={styles.addButton}
        onPress={addDecision}
        testID="add-decision-button">
        <Icon
          name="plus"
          size={16}
          color="#2196F3"
          style={styles.addButtonIcon}
        />
        <Text style={styles.addButtonText}>Add Decision</Text>
      </TouchableOpacity>
    </View>
  );
};

export default DecisionsSection;
