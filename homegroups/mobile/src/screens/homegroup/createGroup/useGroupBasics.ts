import {useState} from 'react';
import {Alert} from 'react-native';
import type {Meeting, MeetingType} from '../../../types';

/** Step 1 state: name, description, type and the hidden founded date. */
export function useGroupBasics(initialMeeting?: Meeting) {
  const [groupName, setGroupName] = useState<string>(
    initialMeeting ? `${initialMeeting.name} Group` : '',
  );
  const [groupDescription, setGroupDescription] = useState<string>(
    initialMeeting
      ? `A recovery group that meets at ${initialMeeting.name}`
      : '',
  );
  // Set only by a date picker that is never shown, and never sent.
  const [foundedDate, setFoundedDate] = useState<string>('');
  const [groupType, setGroupType] = useState<MeetingType>(
    initialMeeting ? initialMeeting.type : 'AA',
  );
  const [showCustomTypeInput, setShowCustomTypeInput] =
    useState<boolean>(false);
  const [customType, setCustomType] = useState<string>('');

  const selectGroupType = (type: string) => {
    if (type === 'custom') {
      setShowCustomTypeInput(true);
    } else {
      setGroupType(type as MeetingType);
      setShowCustomTypeInput(false);
    }
  };

  const submitCustomType = () => {
    if (customType.trim()) {
      setGroupType(customType.trim() as MeetingType);
      setShowCustomTypeInput(false);
    } else {
      Alert.alert('Error', 'Please enter a custom group type');
    }
  };

  return {
    groupName,
    setGroupName,
    groupDescription,
    setGroupDescription,
    foundedDate,
    setFoundedDate,
    groupType,
    showCustomTypeInput,
    customType,
    setCustomType,
    selectGroupType,
    submitCustomType,
  };
}

export type GroupBasics = ReturnType<typeof useGroupBasics>;
