/**
 * The minutes form: every field's state, and the one-time load that fills it
 * from `business_meetings/{id}/minutes/record` (or, for new minutes,
 * prefills the secretary from the signed-in user's display name).
 */
import {useCallback, useEffect, useState} from 'react';
import {doc, getDoc, getFirestore} from '@react-native-firebase/firestore';
import type {MeetingMinutesDocument} from '../../../types/schema';
import {logger} from '../../../utils/logger';
import type {MinutesFormValues} from './editMeetingMinutesRules';
import {useMinutesLists} from './useMinutesLists';

export function useMinutesForm(
  businessMeetingId: string,
  currentUser: {uid: string} | null,
) {
  const [loading, setLoading] = useState(true);

  // Form state
  const [chair, setChair] = useState('');
  const [secretary, setSecretary] = useState('');
  const [attendanceCount, setAttendanceCount] = useState('0');
  const [memberQuorum, setMemberQuorum] = useState(false);
  const [openedAt, setOpenedAt] = useState('');
  const [closedAt, setClosedAt] = useState('');
  const [openingPrayer, setOpeningPrayer] = useState(true);
  const [closingPrayer, setClosingPrayer] = useState(true);

  // Treasury
  const [openingBalance, setOpeningBalance] = useState('');
  const [collection7th, setCollection7th] = useState('');
  const [expenses, setExpenses] = useState('');
  const [closingBalance, setClosingBalance] = useState('');
  const [prudentReserve, setPrudentReserve] = useState('');
  const [treasuryNotes, setTreasuryNotes] = useState('');

  const lists = useMinutesLists();
  const {agendaItems, setAgendaItems, decisions, setDecisions} = lists;
  const [nextMeetingLocation, setNextMeetingLocation] = useState('');
  const [announcements, setAnnouncements] = useState('');

  const loadExistingMinutes = useCallback(async () => {
    try {
      const snap = await getDoc(
        doc(
          getFirestore(),
          'business_meetings',
          businessMeetingId,
          'minutes',
          'record',
        ),
      );

      if (snap.exists()) {
        const data = snap.data() as MeetingMinutesDocument;
        setChair(data.chair || '');
        setSecretary(data.secretary || '');
        setAttendanceCount(String(data.attendanceCount || 0));
        setMemberQuorum(data.memberQuorum || false);
        setOpenedAt(data.openedAt || '');
        setClosedAt(data.closedAt || '');
        setOpeningPrayer(data.openingPrayer !== false);
        setClosingPrayer(data.closingPrayer !== false);
        if (data.treasuryReport) {
          setOpeningBalance(String(data.treasuryReport.openingBalance || ''));
          setCollection7th(
            String(data.treasuryReport.collection7thTradition || ''),
          );
          setExpenses(String(data.treasuryReport.expenses || ''));
          setClosingBalance(String(data.treasuryReport.closingBalance || ''));
          setPrudentReserve(String(data.treasuryReport.prudentReserve || ''));
          setTreasuryNotes(data.treasuryReport.notes || '');
        }
        setAgendaItems(data.agendaItems || []);
        setDecisions(data.decisions || []);
        setNextMeetingLocation(data.nextMeetingLocation || '');
        setAnnouncements(data.announcements || '');
      } else {
        // Pre-fill secretary with current user name
        const userDoc = currentUser
          ? await getDoc(doc(getFirestore(), 'users', currentUser.uid))
          : null;
        if (userDoc?.exists()) {
          setSecretary(userDoc.data()?.displayName || '');
        }
      }
    } catch (err) {
      logger.error('Error loading existing minutes', err);
    } finally {
      setLoading(false);
    }
  }, [businessMeetingId, currentUser, setAgendaItems, setDecisions]);

  useEffect(() => {
    loadExistingMinutes();
  }, [loadExistingMinutes]);

  const values: MinutesFormValues = {
    chair,
    secretary,
    attendanceCount,
    memberQuorum,
    openedAt,
    closedAt,
    openingPrayer,
    closingPrayer,
    openingBalance,
    collection7th,
    expenses,
    closingBalance,
    prudentReserve,
    treasuryNotes,
    agendaItems,
    decisions,
    nextMeetingLocation,
    announcements,
  };

  return {
    loading,
    values,
    lists,
    setChair,
    setSecretary,
    setAttendanceCount,
    setMemberQuorum,
    setOpenedAt,
    setClosedAt,
    setOpeningPrayer,
    setClosingPrayer,
    setOpeningBalance,
    setCollection7th,
    setExpenses,
    setClosingBalance,
    setPrudentReserve,
    setTreasuryNotes,
    setNextMeetingLocation,
    setAnnouncements,
  };
}

export type MinutesForm = ReturnType<typeof useMinutesForm>;
