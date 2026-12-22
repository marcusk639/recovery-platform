import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  createMeeting,
  updateMeeting,
} from '../../../store/slices/meetingsSlice';
import type {Meeting} from '../../../types';
import {logger} from '../../../utils/logger';

type FormErrors = {
  day?: string;
  time?: string;
  location?: string;
  address?: string;
  link?: string;
};

/**
 * State for the two sheets a template opens: the details sheet and the
 * add/edit form. They share one selected meeting, as on main: closing the
 * details sheet keeps it, closing the form clears it.
 */
export function useMeetingSheets(
  groupId: string,
  reload: (force: boolean) => void,
) {
  const dispatch = useAppDispatch();
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [meetingDetailsVisible, setMeetingDetailsVisible] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openAddForm = () => {
    setSelectedMeeting(null);
    setIsModalVisible(true);
  };

  const openEditForm = (meeting: Meeting) => {
    setSelectedMeeting(meeting);
    setIsModalVisible(true);
  };

  const closeForm = () => {
    setIsModalVisible(false);
    setSelectedMeeting(null);
    setErrors({});
  };

  const submitForm = async (meetingData: Partial<Meeting>) => {
    setIsSubmitting(true);
    try {
      if (selectedMeeting?.id) {
        await dispatch(
          updateMeeting({meetingId: selectedMeeting.id, meetingData}),
        ).unwrap();
      } else {
        await dispatch(createMeeting({groupId, meetingData})).unwrap();
      }
      setIsModalVisible(false);
      setSelectedMeeting(null);
      reload(true);
    } catch (error: any) {
      logger.error('Saving meeting', error);
      Alert.alert(
        'Error',
        error.message || 'Failed to save meeting. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const showDetails = (meeting: Meeting) => {
    setSelectedMeeting(meeting);
    setMeetingDetailsVisible(true);
  };

  const closeDetails = () => setMeetingDetailsVisible(false);

  return {
    selectedMeeting,
    isModalVisible,
    meetingDetailsVisible,
    errors,
    isSubmitting,
    openAddForm,
    openEditForm,
    closeForm,
    submitForm,
    showDetails,
    closeDetails,
  };
}
