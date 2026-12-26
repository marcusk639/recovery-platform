import React, {useEffect, useLayoutEffect} from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {GroupStackParamList} from '../../types/navigation';
import {useAppDispatch, useAppSelector} from '../../store';
import {
  selectMeetingInstanceById,
  fetchUpcomingMeetingInstances,
} from '../../store/slices/meetingsSlice';
import {useMeetingCheckIn} from './editMeetingInstance/useMeetingCheckIn';
import {useInstanceForm} from './editMeetingInstance/useInstanceForm';
import {useSaveInstance} from './editMeetingInstance/useSaveInstance';
import DateTimeSection from './editMeetingInstance/DateTimeSection';
import LocationSection from './editMeetingInstance/LocationSection';
import StatusSection from './editMeetingInstance/StatusSection';
import StepStudySection from './editMeetingInstance/StepStudySection';
import CheckInSection from './editMeetingInstance/CheckInSection';
import {styles} from './editMeetingInstance/styles';

type ScreenRouteProp = RouteProp<GroupStackParamList, 'EditMeetingInstance'>;
type ScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'EditMeetingInstance'
>;

const EditMeetingInstanceScreen: React.FC = () => {
  const route = useRoute<ScreenRouteProp>();
  const navigation = useNavigation<ScreenNavigationProp>();
  const {groupId, instanceId} = route.params;
  const dispatch = useAppDispatch();

  const instance = useAppSelector(state =>
    selectMeetingInstanceById(state, instanceId),
  );

  const checkIn = useMeetingCheckIn(instance, instanceId, groupId);

  // Fetch instance if not in store
  useEffect(() => {
    if (!instance) {
      dispatch(fetchUpcomingMeetingInstances(groupId));
    }
  }, [dispatch, groupId, instance]);

  const {
    form,
    setField,
    showDatePicker,
    showTimePicker,
    openDatePicker,
    openTimePicker,
    handleDateChange,
    handleTimeChange,
  } = useInstanceForm(instance);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: instance?.name || 'Edit Meeting Instance',
    });
  }, [navigation, instance]);

  const {isSaving, handleSave} = useSaveInstance(
    instance,
    instanceId,
    form,
    () => navigation.goBack(),
  );

  if (!instance) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading meeting instance...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}>
        <DateTimeSection
          scheduledAt={form.scheduledAt}
          showDatePicker={showDatePicker}
          showTimePicker={showTimePicker}
          onOpenDate={openDatePicker}
          onOpenTime={openTimePicker}
          onDateChange={handleDateChange}
          onTimeChange={handleTimeChange}
        />

        <LocationSection form={form} setField={setField} />

        <StatusSection form={form} setField={setField} />

        {/* V3.5: Step being studied — only for step study meetings */}
        {instance.format === 'step_study' && (
          <StepStudySection
            currentStep={form.currentStep}
            onChangeStep={text => setField('currentStep', text)}
          />
        )}

        <TouchableOpacity
          style={[styles.saveButton, isSaving && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={isSaving}>
          {isSaving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveButtonText}>Save Changes</Text>
          )}
        </TouchableOpacity>

        <CheckInSection
          inCheckInWindow={checkIn.inCheckInWindow}
          checkedIn={checkIn.checkedIn}
          isCheckingIn={checkIn.isCheckingIn}
          attendeeCount={instance.attendeeCount}
          onCheckIn={checkIn.handleCheckIn}
        />
      </ScrollView>
    </View>
  );
};

export default EditMeetingInstanceScreen;
