import {useEffect, useState} from 'react';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchGroupById,
  selectGroupById,
} from '../../../store/slices/groupsSlice';
import type {Meeting} from '../../../types';
import {logGroupFetchError} from './failureLogging';

/**
 * The meeting-details modal: which meeting is shown, and its group, fetched
 * each time the modal opens on a meeting that has one.
 */
export function useMeetingDetails() {
  const dispatch = useAppDispatch();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [visible, setVisible] = useState(false);
  const groupId = meeting?.groupId;
  const group = useAppSelector(state =>
    groupId ? selectGroupById(state, groupId) : null,
  );

  useEffect(() => {
    if (!groupId || !visible) {
      return;
    }
    dispatch(fetchGroupById(groupId)).unwrap().catch(logGroupFetchError);
  }, [groupId, visible, dispatch]);

  return {
    meeting,
    visible,
    group,
    open: (next: Meeting) => {
      setMeeting(next);
      setVisible(true);
    },
    close: () => setVisible(false),
  };
}
