import React from 'react';
import {Text, TextInput, View} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons/static';
import type {StepNoteDocument} from '../../../types/schema';
import {styles} from './styles';

type Props = {
  isReadOnly: boolean;
  currentStepNote: StepNoteDocument | undefined;
  noteContent: string;
  onChangeNote: (text: string) => void;
  onSaveNote: () => void;
  isNotePrivate: boolean;
};

/** My Notes: an editable field on the own view, plain text for a sponsor. */
const NotesCard: React.FC<Props> = ({
  isReadOnly,
  currentStepNote,
  noteContent,
  onChangeNote,
  onSaveNote,
  isNotePrivate,
}) => (
  <View style={styles.card}>
    <Text style={styles.sectionTitle}>My Notes</Text>

    {isReadOnly ? (
      <Text style={styles.readOnlyNote}>
        {currentStepNote?.content || 'No notes for this step.'}
      </Text>
    ) : (
      <>
        <TextInput
          style={styles.noteInput}
          multiline
          numberOfLines={6}
          value={noteContent}
          onChangeText={onChangeNote}
          onBlur={onSaveNote}
          placeholder="Write your thoughts, reflections, or work for this step..."
          placeholderTextColor="#9E9E9E"
          textAlignVertical="top"
        />
        <View style={styles.privacyRow}>
          <Icon
            name={isNotePrivate ? 'lock-closed-outline' : 'earth-outline'}
            size={16}
            color="#757575"
          />
          <Text style={styles.privacyText}>
            {isNotePrivate
              ? 'Private — only you (and sponsor if shared) can see this'
              : 'Shared with sponsor'}
          </Text>
        </View>
      </>
    )}
  </View>
);

export default NotesCard;
