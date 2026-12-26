import React from 'react';
import {View, Text, TextInput, Switch} from 'react-native';
import type {MinutesForm} from './useMinutesForm';
import {styles} from './styles';

/** Chair, secretary, attendance, quorum, open/close times and prayers. */
const MeetingInfoSection: React.FC<{form: MinutesForm}> = ({form}) => {
  const {
    chair,
    secretary,
    attendanceCount,
    memberQuorum,
    openedAt,
    closedAt,
    openingPrayer,
    closingPrayer,
  } = form.values;
  const {
    setChair,
    setSecretary,
    setAttendanceCount,
    setMemberQuorum,
    setOpenedAt,
    setClosedAt,
    setOpeningPrayer,
    setClosingPrayer,
  } = form;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Meeting Info</Text>
      <Text style={styles.fieldLabel}>Chair</Text>
      <TextInput
        style={styles.textInput}
        value={chair}
        onChangeText={setChair}
        placeholder="Chair name"
        placeholderTextColor="#9E9E9E"
      />
      <Text style={styles.fieldLabel}>Secretary</Text>
      <TextInput
        style={styles.textInput}
        value={secretary}
        onChangeText={setSecretary}
        placeholder="Secretary name"
        placeholderTextColor="#9E9E9E"
      />
      <Text style={styles.fieldLabel}>Attendance Count</Text>
      <TextInput
        style={styles.textInput}
        value={attendanceCount}
        onChangeText={setAttendanceCount}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor="#9E9E9E"
      />
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Quorum met</Text>
        <Switch value={memberQuorum} onValueChange={setMemberQuorum} />
      </View>
      <Text style={styles.fieldLabel}>Opened at</Text>
      <TextInput
        style={styles.textInput}
        value={openedAt}
        onChangeText={setOpenedAt}
        placeholder="7:32 PM"
        placeholderTextColor="#9E9E9E"
      />
      <Text style={styles.fieldLabel}>Closed at</Text>
      <TextInput
        style={styles.textInput}
        value={closedAt}
        onChangeText={setClosedAt}
        placeholder="8:15 PM"
        placeholderTextColor="#9E9E9E"
      />
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Opening prayer</Text>
        <Switch value={openingPrayer} onValueChange={setOpeningPrayer} />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Closing prayer</Text>
        <Switch value={closingPrayer} onValueChange={setClosingPrayer} />
      </View>
    </View>
  );
};

export default MeetingInfoSection;
