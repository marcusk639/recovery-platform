import React, {useEffect} from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {getAuth} from '@react-native-firebase/auth';
import {GroupStackParamList} from '../../types/navigation';
import {minutesDateLabel} from './editMeetingMinutes/editMeetingMinutesRules';
import {useMinutesForm} from './editMeetingMinutes/useMinutesForm';
import {useSaveMinutes} from './editMeetingMinutes/useSaveMinutes';
import MeetingInfoSection from './editMeetingMinutes/MeetingInfoSection';
import TreasurySection from './editMeetingMinutes/TreasurySection';
import AgendaSection from './editMeetingMinutes/AgendaSection';
import DecisionsSection from './editMeetingMinutes/DecisionsSection';
import NextMeetingSection from './editMeetingMinutes/NextMeetingSection';
import SaveDraftButton from './editMeetingMinutes/SaveDraftButton';
import {styles} from './editMeetingMinutes/styles';

type EditMeetingMinutesRouteProp = RouteProp<
  GroupStackParamList,
  'EditMeetingMinutes'
>;
type EditMeetingMinutesNavigationProp =
  StackNavigationProp<GroupStackParamList>;

const EditMeetingMinutesScreen: React.FC = () => {
  const route = useRoute<EditMeetingMinutesRouteProp>();
  const navigation = useNavigation<EditMeetingMinutesNavigationProp>();
  const {groupId, groupName, businessMeetingId, meetingDate} = route.params;
  const currentUser = getAuth().currentUser;

  const form = useMinutesForm(businessMeetingId, currentUser);
  const {chair, secretary, attendanceCount} = form.values;
  const {saving, handleSave} = useSaveMinutes({
    navigation,
    groupId,
    groupName,
    businessMeetingId,
    meetingDate,
    values: form.values,
  });

  const dateLabel = minutesDateLabel(meetingDate);

  // Re-registers only when these deps change, so the header Save keeps the
  // handleSave (and form values) from that render.
  useEffect(() => {
    navigation.setOptions({
      title: `Record Minutes — ${dateLabel}`,
      headerRight: () => (
        <TouchableOpacity
          style={styles.headerButton}
          onPress={handleSave}
          disabled={saving}
          testID="save-minutes-header-button">
          {saving ? (
            <ActivityIndicator size="small" color="#2196F3" />
          ) : (
            <Text style={styles.headerSaveText}>Save</Text>
          )}
        </TouchableOpacity>
      ),
    });
  }, [navigation, saving, chair, secretary, attendanceCount]);

  if (form.loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} testID="edit-meeting-minutes-screen">
      <MeetingInfoSection form={form} />
      <TreasurySection form={form} />
      <AgendaSection lists={form.lists} />
      <DecisionsSection lists={form.lists} />
      <NextMeetingSection form={form} />
      <SaveDraftButton saving={saving} onPress={handleSave} />
      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
};

export default EditMeetingMinutesScreen;
