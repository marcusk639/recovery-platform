import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import {Input} from '../../../components/common/Input';
import DayPicker from '../../../components/groups/DayPicker';
import TimePicker from '../../../components/groups/TimePicker';
import LocationPicker from '../../../components/groups/LocationPicker';
import type {Meeting} from '../../../types';
import type {FormErrors} from './createGroupRules';
import {meetingAddress} from './meetingRules';
import type {PickedPlace} from './locationRules';
import {meetingStyles} from './meetingStyles';

type Props = {
  meeting: Meeting;
  errors: FormErrors;
  update: (field: keyof Meeting, value: unknown) => void;
  onPlaceSelect: (place: PickedPlace) => void;
};

/** The basic info and location of the meeting being edited. */
const MeetingForm: React.FC<Props> = ({
  meeting,
  errors,
  update,
  onPlaceSelect,
}) => (
  <>
    <View style={meetingStyles.formSection}>
      <Text style={meetingStyles.formSectionTitle}>Basic Info</Text>

      <Input
        label="Meeting Name"
        value={meeting.name}
        onChangeText={value => update('name', value)}
        placeholder="Enter meeting name"
        testID="create-group-meeting-name-input"
      />

      <DayPicker
        selectedDay={meeting.day}
        onSelectDay={value => update('day', value)}
      />

      <TimePicker
        selectedTime={meeting.time}
        onSelectTime={value => update('time', value)}
      />

      <Input
        label="Format"
        value={meeting.format}
        onChangeText={value => update('format', value)}
        placeholder="Enter meeting format"
      />
    </View>

    <View style={meetingStyles.formSection}>
      <Text style={meetingStyles.formSectionTitle}>Meeting Location</Text>

      <View style={meetingStyles.onlineToggle}>
        <Text style={meetingStyles.onlineToggleLabel}>Online Meeting</Text>
        <TouchableOpacity
          style={[
            meetingStyles.toggleButton,
            meeting.online ? meetingStyles.toggleButtonActive : {},
          ]}
          onPress={() => update('online', !meeting.online)}>
          <Text
            style={[
              meetingStyles.toggleButtonText,
              meeting.online ? meetingStyles.toggleButtonTextActive : {},
            ]}>
            {meeting.online ? 'Yes' : 'No'}
          </Text>
        </TouchableOpacity>
      </View>

      {meeting.online ? (
        <Input
          label="Online Meeting Link"
          value={meeting.link || ''}
          onChangeText={value => update('link', value)}
          error={errors.link}
          placeholder="Enter online meeting link"
        />
      ) : (
        <>
          <Input
            label="Location Name"
            value={meeting.location}
            onChangeText={value => update('location', value)}
            error={errors.location}
            placeholder="Enter location name"
            testID="create-group-location-input"
          />

          <LocationPicker
            label="Address"
            initialAddress={meetingAddress(meeting) || ''}
            initialLocation={
              meeting.lat && meeting.lng
                ? {latitude: meeting.lat, longitude: meeting.lng}
                : undefined
            }
            onLocationSelect={onPlaceSelect}
          />
        </>
      )}
    </View>
  </>
);

export default MeetingForm;
