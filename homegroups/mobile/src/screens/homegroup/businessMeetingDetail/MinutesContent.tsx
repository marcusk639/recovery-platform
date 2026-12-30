import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {shared} from './styles';

type Props = {
  meetingId: string;
  minutes: string | undefined;
  isAdmin: boolean;
  onEdit: () => void;
  onOpenStructured: () => void;
};

/** The minutes section's content: the text, its editor button and the
 * link to structured minutes (V4.1). */
export function MinutesContent({
  meetingId,
  minutes,
  isAdmin,
  onEdit,
  onOpenStructured,
}: Props) {
  return (
    <View>
      {minutes ? (
        <Text style={styles.minutesText}>{minutes}</Text>
      ) : (
        <Text style={shared.emptyText}>No minutes recorded yet</Text>
      )}
      {isAdmin && (
        <TouchableOpacity style={shared.manageButton} onPress={onEdit}>
          <Icon name="pencil" size={20} color="#2196F3" />
          <Text style={shared.manageButtonText}>
            {minutes ? 'Edit Minutes' : 'Add Minutes'}
          </Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity
        style={[shared.manageButton, styles.structuredButton]}
        onPress={onOpenStructured}
        testID={`business-meeting-view-minutes-${meetingId}`}>
        <Icon name="notebook-outline" size={20} color="#7B1FA2" />
        <Text style={[shared.manageButtonText, styles.structuredText]}>
          Structured Minutes
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  minutesText: {
    fontSize: 14,
    color: '#424242',
    lineHeight: 22,
  },
  structuredButton: {
    marginTop: 8,
    borderColor: '#7B1FA2',
  },
  structuredText: {
    color: '#7B1FA2',
  },
});
