import {useState, useEffect, useMemo} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {doc, getDoc, getFirestore} from '@react-native-firebase/firestore';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {MeetingInstance} from '../../../types';
import {logger} from '../../../utils/logger';
import {isWithinCheckInWindow} from './editMeetingInstanceRules';

/**
 * Check-in for the signed-in user: whether the window is open, whether they
 * already checked in (their own attendance record), and the check-in call.
 */
export function useMeetingCheckIn(
  instance: MeetingInstance | undefined,
  instanceId: string,
  groupId: string,
) {
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);

  const currentUser = getAuth().currentUser;

  // Determine check-in window based on scheduled time
  const inCheckInWindow = useMemo(
    () =>
      instance && !instance.isCancelled
        ? isWithinCheckInWindow(instance.scheduledAt)
        : false,
    // Re-evaluate when instance changes; this is a derived value at render time
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [instance?.scheduledAt, instance?.isCancelled],
  );

  // Determine if current user already checked in.
  //
  // Reads this user's own attendance record rather than the instance's attendee
  // list: meetingInstances is world-readable for meeting discovery, so the list
  // no longer lives there.
  useEffect(() => {
    if (!instance?.id || !currentUser) {
      return;
    }
    let cancelled = false;
    getDoc(
      doc(
        getFirestore(),
        `users/${currentUser.uid}/meetingAttendance/${instance.id}`,
      ),
    )
      .then(snap => {
        if (!cancelled) {
          setCheckedIn(snap.exists());
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCheckedIn(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [instance?.id, currentUser]);

  const handleCheckIn = async () => {
    if (!currentUser) {
      Alert.alert('Error', 'You must be signed in to check in.');
      return;
    }
    setIsCheckingIn(true);
    try {
      // groupId is required by the callable (it throws invalid-argument without
      // it) and is used to verify group membership before recording attendance.
      // Omitting it made every check-in from this screen fail.
      const result = await httpsCallable(
        getFunctions(),
        'checkInToMeeting',
      )({
        instanceId,
        groupId,
      });
      const data = result.data as {
        success: boolean;
        attendeeCount: number;
        alreadyCheckedIn: boolean;
      };
      if (data.alreadyCheckedIn) {
        Alert.alert(
          'Already Checked In',
          'You have already checked in to this meeting.',
        );
      } else {
        setCheckedIn(true);
        Alert.alert(
          'Checked In!',
          `You're checked in. ${data.attendeeCount} member(s) attending.`,
        );
      }
    } catch (error: any) {
      logger.error('Check-in error', error);
      Alert.alert(
        'Check-In Failed',
        error.message || 'Unable to check in. Please try again.',
      );
    } finally {
      setIsCheckingIn(false);
    }
  };

  return {inCheckInWindow, checkedIn, isCheckingIn, handleCheckIn};
}
