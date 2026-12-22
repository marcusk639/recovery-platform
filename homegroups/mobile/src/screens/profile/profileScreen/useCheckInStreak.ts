import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {doc, getDoc, getFirestore} from '@react-native-firebase/firestore';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {checkInAlert, errorMessage} from './profileRules';

export type StreakData = {
  currentStreak: number;
  longestStreak: number;
  lastCheckInDate: string;
};

type CheckInResult = StreakData & {isNewDay: boolean};

/**
 * The daily check-in streak: read once from users/{uid} on mount, then
 * replaced by each recordCheckIn result.
 */
export function useCheckInStreak() {
  const [streakData, setStreakData] = useState<StreakData | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);

  useEffect(() => {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      return;
    }
    getDoc(doc(getFirestore(), 'users', currentUser.uid))
      .then(userSnap => {
        if (userSnap.data()?.checkInStreak) {
          setStreakData(userSnap.data()!.checkInStreak);
        }
      })
      .catch(() => {});
  }, []);

  const checkIn = async () => {
    setCheckingIn(true);
    try {
      const fn = httpsCallable(getFunctions(), 'recordCheckIn');
      const result = await fn({});
      const data = result.data as CheckInResult;
      setStreakData({
        currentStreak: data.currentStreak,
        longestStreak: data.longestStreak,
        lastCheckInDate: data.lastCheckInDate,
      });
      Alert.alert(...checkInAlert(data));
    } catch (err) {
      Alert.alert('Error', errorMessage(err, 'Failed to record check-in.'));
    } finally {
      setCheckingIn(false);
    }
  };

  return {streakData, checkingIn, checkIn};
}
