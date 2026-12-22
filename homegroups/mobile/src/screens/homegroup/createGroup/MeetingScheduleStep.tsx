import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import type {FormErrors} from './createGroupRules';
import MeetingForm from './MeetingForm';
import {meetingStyles} from './meetingStyles';
import {styles} from './styles';
import type {MeetingsEditor} from './useMeetingsEditor';

type Props = {editor: MeetingsEditor; errors: FormErrors; groupName: string};

/** Step 2: the meeting tabs and the form for the meeting being edited. */
const MeetingScheduleStep: React.FC<Props> = ({editor, errors, groupName}) => {
  const {meetings, currentMeeting, currentMeetingIndex} = editor;
  const addMeeting = () => editor.addMeeting(groupName);

  // Unreachable: step 2 always opens with a meeting.
  if (meetings.length === 0) {
    return (
      <View style={styles.stepContainer}>
        <Text style={styles.stepTitle}>Meeting Schedule</Text>
        <View style={meetingStyles.emptyStateContainer}>
          <Text style={meetingStyles.emptyStateText}>
            No meetings added yet.
          </Text>
          <Button
            title="Add First Meeting"
            onPress={addMeeting}
            style={meetingStyles.emptyStateButton}
          />
        </View>
      </View>
    );
  }

  if (!currentMeeting) {
    return null;
  }

  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Meeting Schedule</Text>

      <View style={meetingStyles.meetingSelector}>
        <Text style={meetingStyles.meetingSelectorLabel}>Meetings:</Text>
        <View style={meetingStyles.meetingTabsContainer}>
          {meetings.map((item, index) => (
            <TouchableOpacity
              key={`meeting-${index}`}
              style={[
                meetingStyles.meetingTab,
                currentMeetingIndex === index && meetingStyles.activeMeetingTab,
              ]}
              onPress={() => editor.setCurrentMeetingIndex(index)}>
              <Text
                style={[
                  meetingStyles.meetingTabText,
                  currentMeetingIndex === index &&
                    meetingStyles.activeMeetingTabText,
                ]}>
                Meeting {index + 1}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity
          style={meetingStyles.addMeetingButton}
          onPress={addMeeting}>
          <Text style={meetingStyles.addMeetingButtonText}>+</Text>
        </TouchableOpacity>
      </View>

      <View style={meetingStyles.meetingDetails}>
        <View style={meetingStyles.meetingHeader}>
          <Text style={meetingStyles.meetingTitle}>
            Meeting {currentMeetingIndex + 1}
          </Text>
          {meetings.length > 1 && (
            <TouchableOpacity
              style={meetingStyles.removeMeetingButton}
              onPress={() => editor.removeMeeting(currentMeetingIndex)}>
              <Text style={meetingStyles.removeMeetingButtonText}>Remove</Text>
            </TouchableOpacity>
          )}
        </View>

        <MeetingForm
          meeting={currentMeeting}
          errors={errors}
          update={editor.updateCurrentMeeting}
          onPlaceSelect={editor.selectMeetingPlace}
        />
      </View>
    </View>
  );
};

export default MeetingScheduleStep;
