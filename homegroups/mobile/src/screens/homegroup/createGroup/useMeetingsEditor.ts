import {useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import type {Meeting, MeetingType} from '../../../types';
import {logger} from '../../../utils/logger';
import {
  addedMeeting,
  defaultMeeting,
  indexAfterRemoval,
  meetingFromRoute,
  withMeetingUpdate,
  withoutMeeting,
} from './meetingRules';
import {
  meetingLocationUpdates,
  needsStreetFallback,
  type PickedPlace,
} from './locationRules';

/**
 * Step 2 state: the meeting list and the meeting being edited. Every update
 * starts from this render's list, not the latest one, as the screen did.
 */
export function useMeetingsEditor(initialMeeting?: Meeting) {
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    initialMeeting ? [meetingFromRoute(initialMeeting)] : [],
  );
  const [currentMeetingIndex, setCurrentMeetingIndex] = useState<number>(0);
  const currentMeeting = meetings[currentMeetingIndex];

  const updateCurrentMeeting = (
    field: keyof Meeting | Partial<Meeting>,
    value?: unknown,
  ): void => {
    setMeetings(withMeetingUpdate(meetings, currentMeetingIndex, field, value));
  };

  /** Gives step 2 its first meeting when there is none. */
  const ensureMeeting = (groupName: string, groupType: MeetingType) => {
    if (meetings.length === 0) {
      setMeetings([defaultMeeting(groupName, groupType)]);
    }
  };

  const addMeeting = (groupName: string): void => {
    const added = addedMeeting(
      meetings[0],
      groupName,
      getAuth().currentUser?.uid || '',
      new Date(),
    );
    setMeetings([...meetings, added]);
    setCurrentMeetingIndex(meetings.length);
  };

  const removeMeeting = (index: number): void => {
    if (meetings.length <= 1) {
      Alert.alert('Error', 'You must have at least one meeting');
      return;
    }
    const remaining = withoutMeeting(meetings, index);
    setMeetings(remaining);
    if (currentMeetingIndex >= remaining.length) {
      setCurrentMeetingIndex(
        indexAfterRemoval(currentMeetingIndex, remaining.length),
      );
    }
  };

  const selectMeetingPlace = (place: PickedPlace): void => {
    updateCurrentMeeting(meetingLocationUpdates(place, currentMeeting));
    // Reads the meeting as it was before this pick (kept as-is): a street
    // left without an address by an earlier pick overwrites this one.
    setTimeout(() => {
      const before = meetings[currentMeetingIndex];
      logger.debug('Checking the meeting address after a place pick');
      if (needsStreetFallback(before)) {
        logger.debug('Setting the meeting address from its street');
        updateCurrentMeeting('address', before.street);
      }
    }, 200);
  };

  return {
    meetings,
    currentMeeting,
    currentMeetingIndex,
    setCurrentMeetingIndex,
    updateCurrentMeeting,
    ensureMeeting,
    addMeeting,
    removeMeeting,
    selectMeetingPlace,
  };
}

export type MeetingsEditor = ReturnType<typeof useMeetingsEditor>;
