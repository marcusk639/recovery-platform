import {useState} from 'react';
import {Alert} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {
  getDaysLabel,
  MilestoneDoc,
  SharingMilestone,
  sobrietyDateInputFor,
} from './groupMilestonesRules';

interface Options {
  groupId: string;
  currentUser: User | null;
  loadData: () => Promise<void>;
  offerCard: (milestone: SharingMilestone) => void;
}

/** The record-chip form: its fields, how it opens, and the recordMilestone call. */
export function useRecordMilestone({
  groupId,
  currentUser,
  loadData,
  offerCard,
}: Options) {
  const [recordModalVisible, setRecordModalVisible] = useState(false);
  const [selectedMember, setSelectedMember] = useState<MilestoneDoc | null>(
    null,
  );
  const [selectedDays, setSelectedDays] = useState<number>(30);
  const [sobrietyDateInput, setSobrietyDateInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [recording, setRecording] = useState(false);

  const openRecordModal = (doc: MilestoneDoc) => {
    setSelectedMember(doc);
    // Pre-fill sobrietyDate from existing doc
    setSobrietyDateInput(sobrietyDateInputFor(doc));
    // Default days to nextMilestoneDays if available
    setSelectedDays(doc.nextMilestoneDays || 30);
    setNotesInput('');
    setRecordModalVisible(true);
  };

  const openRecordModalForNew = () => {
    setSelectedMember(null);
    setSobrietyDateInput('');
    setSelectedDays(30);
    setNotesInput('');
    setRecordModalVisible(true);
  };

  const handleRecordMilestone = async () => {
    if (!selectedMember && !sobrietyDateInput) {
      Alert.alert(
        'Required',
        'Please select a member and enter their sobriety date.',
      );
      return;
    }

    // Build memberId from group_members format
    const memberId = selectedMember ? selectedMember.memberId : undefined;

    if (!memberId) {
      Alert.alert('Error', 'Could not determine member ID.');
      return;
    }

    setRecording(true);
    try {
      const recordMilestone = httpsCallable(getFunctions(), 'recordMilestone');
      await recordMilestone({
        groupId,
        memberId,
        days: selectedDays,
        sobrietyDate: sobrietyDateInput || undefined,
        notes: notesInput.trim() || undefined,
      });

      setRecordModalVisible(false);

      // Offer to share anniversary card
      if (selectedMember) {
        offerCard({
          doc: selectedMember,
          record: {
            days: selectedDays,
            chipGivenAt: new Date().toISOString(),
            chipGivenBy: currentUser?.uid || '',
            notes: notesInput || undefined,
          },
        });
      }

      await loadData();
      Alert.alert(
        'Success',
        `${getDaysLabel(selectedDays)} milestone recorded!`,
      );
    } catch (error: any) {
      logger.error('Error recording milestone', error);
      Alert.alert('Error', error.message || 'Failed to record milestone.');
    } finally {
      setRecording(false);
    }
  };

  return {
    recordModalVisible,
    selectedMember,
    selectedDays,
    setSelectedDays,
    sobrietyDateInput,
    setSobrietyDateInput,
    notesInput,
    setNotesInput,
    recording,
    openRecordModal,
    openRecordModalForNew,
    handleRecordMilestone,
    closeRecordModal: () => setRecordModalVisible(false),
  };
}
