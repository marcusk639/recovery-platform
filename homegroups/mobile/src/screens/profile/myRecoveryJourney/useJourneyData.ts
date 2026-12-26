import {useState, useEffect} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  where,
} from '@react-native-firebase/firestore';
import {
  JourneyData,
  checkInStreakFrom,
  gratitudeFrom,
  lastSixMonths,
  meetingsByMonthMapFrom,
  sobrietyFrom,
  stepWorkFrom,
} from './myRecoveryJourneyRules';

/** Reads the signed-in user's journey once, on mount. */
export function useJourneyData() {
  const [journeyData, setJourneyData] = useState<JourneyData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    const uid = getAuth().currentUser?.uid;
    if (!uid) return;

    setLoading(true);
    try {
      const now = new Date();
      const currentYear = now.getFullYear();
      const yearStart = new Date(currentYear, 0, 1);

      const [userSnap, stepSnap, gratitudeSnap, meetingSnap] =
        await Promise.all([
          // 1. User doc
          getDoc(doc(getFirestore(), 'users', uid)),

          // 2. Step progress
          getDoc(
            doc(getFirestore(), 'users', uid, 'stepProgress', 'current'),
          ).catch(() => null),

          // 3. Gratitude entries this year
          getDocs(
            query(
              collection(getFirestore(), 'users', uid, 'gratitudeEntries'),
              where('date', '>=', `${currentYear}-01-01`),
            ),
          ).catch(() => null),

          // 4. Meetings attended this year, from this user's own attendance
          // index. Previously an `array-contains` scan of meetingInstances,
          // which only worked because that collection is world-readable — the
          // same property that exposed every meeting's attendee list.
          getDocs(
            query(
              collection(getFirestore(), `users/${uid}/meetingAttendance`),
              where('scheduledAt', '>=', yearStart),
            ),
          ).catch(() => null),
        ]);

      // Sobriety calculation
      const userData = userSnap.data() || {};
      const {sobrietyDays, sobrietyStartDate} = sobrietyFrom(userData, now);

      // Check-in streak
      const checkInStreak = checkInStreakFrom(userData);

      // Step work
      const stepData = stepSnap?.data() || {};
      const {currentStep, totalSteps, stepStartDate} = stepWorkFrom(stepData);

      // Gratitude entries
      const gratitudeDates = new Set<string>();
      if (gratitudeSnap) {
        gratitudeSnap.forEach(entryDoc => {
          const docData = entryDoc.data();
          if (docData.date) gratitudeDates.add(docData.date);
        });
      }
      const {gratitudeEntriesThisYear, gratitudeLastEntry, gratitudeHeatmap} =
        gratitudeFrom(gratitudeDates, now);

      // Meeting attendance
      let meetingsThisYear = 0;
      const scheduledAts: any[] = [];

      if (meetingSnap) {
        meetingSnap.forEach(attendanceDoc => {
          meetingsThisYear++;
          const instData = attendanceDoc.data();
          scheduledAts.push(instData.scheduledAt);
        });
      }

      // Build last 6 months of meeting data
      const meetingsByMonth = lastSixMonths(
        meetingsByMonthMapFrom(scheduledAts),
        now,
      );

      // For meetingsTotal, we do a best-effort count (this year only since we only queried this year)
      const meetingsTotal = meetingsThisYear; // Simplified — full history would require additional query

      setJourneyData({
        sobrietyDays,
        sobrietyStartDate,
        checkInStreak,
        meetingsThisYear,
        meetingsTotal,
        meetingsByMonth,
        currentStep,
        totalSteps,
        stepStartDate,
        gratitudeEntriesThisYear,
        gratitudeLastEntry,
        gratitudeHeatmap,
      });
    } catch (err: any) {
      Alert.alert(
        'Error',
        err.message || 'Failed to load recovery journey data.',
      );
    } finally {
      setLoading(false);
    }
  };

  return {journeyData, loading};
}
