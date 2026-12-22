import {useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {createAnnouncement} from '../../../store/slices/announcementsSlice';
import {logger} from '../../../utils/logger';
import {
  createFormError,
  oneHourFromNow,
  withDate,
  withTime,
} from './announcementRules';

/** Pinning and scheduling fields of the create form, with their pickers. */
function useScheduleFields() {
  const [isPinned, setIsPinned] = useState(false);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState<Date>(oneHourFromNow);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  const pickDate = (date: Date | undefined) => {
    setShowDatePicker(false);
    if (date) {
      setScheduledFor(withDate(scheduledFor, date));
    }
  };
  const pickTime = (time: Date | undefined) => {
    setShowTimePicker(false);
    if (time) {
      setScheduledFor(withTime(scheduledFor, time));
    }
  };
  const reset = () => {
    setIsPinned(false);
    setIsScheduled(false);
    setScheduledFor(oneHourFromNow());
    setShowDatePicker(false);
    setShowTimePicker(false);
  };

  return {
    isPinned,
    togglePinned: () => setIsPinned(!isPinned),
    isScheduled,
    toggleScheduled: () => setIsScheduled(!isScheduled),
    scheduledFor,
    showDatePicker,
    openDatePicker: () => setShowDatePicker(true),
    pickDate,
    showTimePicker,
    openTimePicker: () => setShowTimePicker(true),
    pickTime,
    reset,
  };
}

export type CreateAnnouncementForm = ReturnType<
  typeof useCreateAnnouncementForm
>;

/** State and handlers for the create-announcement modal. */
export function useCreateAnnouncementForm(groupId: string) {
  const dispatch = useAppDispatch();
  const [visible, setVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const schedule = useScheduleFields();

  const resetForm = () => {
    setTitle('');
    setContent('');
    schedule.reset();
  };
  const close = () => {
    setVisible(false);
    resetForm();
  };

  const submit = async () => {
    const {isPinned, isScheduled, scheduledFor} = schedule;
    const invalid = createFormError(
      {title, content, isScheduled, scheduledFor},
      new Date(),
    );
    if (invalid) {
      Alert.alert('Error', invalid);
      return;
    }
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      Alert.alert('Error', 'Please sign in to create an announcement.');
      return;
    }
    try {
      setSubmitting(true);
      await dispatch(
        createAnnouncement({
          groupId,
          title: title.trim(),
          content: content.trim(),
          isPinned,
          scheduledFor: isScheduled ? scheduledFor : undefined,
          userId: currentUser.uid,
          memberId: currentUser.uid,
        }),
      ).unwrap();
      close();
      Alert.alert(
        isScheduled ? 'Scheduled!' : 'Posted!',
        isScheduled
          ? `Announcement scheduled for ${scheduledFor.toLocaleString()}`
          : 'Announcement posted successfully',
      );
    } catch (error) {
      logger.error('Creating an announcement', error);
      Alert.alert('Error', 'Failed to create announcement. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    visible,
    open: () => setVisible(true),
    close,
    title,
    setTitle,
    content,
    setContent,
    submitting,
    submit,
    ...schedule,
  };
}
