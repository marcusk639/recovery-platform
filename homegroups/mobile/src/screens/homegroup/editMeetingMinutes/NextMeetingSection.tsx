import React from 'react';
import {View, Text, TextInput} from 'react-native';
import type {MinutesForm} from './useMinutesForm';
import {styles} from './styles';

/** The next meeting's location and announcements. */
const NextMeetingSection: React.FC<{form: MinutesForm}> = ({form}) => {
  const {nextMeetingLocation, announcements} = form.values;
  const {setNextMeetingLocation, setAnnouncements} = form;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Next Meeting</Text>
      <Text style={styles.fieldLabel}>Location</Text>
      <TextInput
        style={styles.textInput}
        value={nextMeetingLocation}
        onChangeText={setNextMeetingLocation}
        placeholder="Location..."
        placeholderTextColor="#9E9E9E"
      />
      <Text style={styles.fieldLabel}>Announcements</Text>
      <TextInput
        style={[styles.textInput, styles.textAreaInput]}
        value={announcements}
        onChangeText={setAnnouncements}
        placeholder="Any announcements..."
        placeholderTextColor="#9E9E9E"
        multiline
      />
    </View>
  );
};

export default NextMeetingSection;
