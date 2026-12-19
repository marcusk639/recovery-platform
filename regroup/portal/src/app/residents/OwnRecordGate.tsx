import { useEffect, type ReactNode } from 'react';
import { Routes } from '@mobile/navigation/types';
import { useGuest } from '@mobile/state/queries/guestQueries';
import { Notice, noticeStyle } from '../Notice';
import { SHIFT_LOG_ROUTE } from '../urls';
import { usePeerLeaderOwnRecord } from './own-record';

const NOTES: string = Routes.StaffNotes;
const DOCUMENTS: string = Routes.Documents;
// The shift log is StaffNotesFeed too: with a resident's id from the URL's query
// (type=resident_note&guestId=...) it lists that resident's notes.
const SHIFT_LOG: string = SHIFT_LOG_ROUTE;

// By URL too (D26): a peer leader's own staff notes are refused, and their own
// documents open read-only. Sits inside ResidentGate, so the resident is already
// confirmed to belong to the house. Display only: the rules still decide (D24).
export function OwnRecordGate(props: {
  houseId: string;
  guestId: string;
  routeName: string;
  routeParams?: { readOnly?: unknown };
  navigation?: { setParams?: (params: object) => void };
  children: ReactNode;
}) {
  const { houseId, guestId, routeName, routeParams, navigation, children } = props;
  const { data: guest } = useGuest(guestId, true);
  const { own, checking } = usePeerLeaderOwnRecord(
    houseId,
    guest as { userId?: unknown } | undefined,
  );
  const setParams = navigation?.setParams;
  const notes = routeName === NOTES || routeName === SHIFT_LOG;
  const guarded = notes || routeName === DOCUMENTS;
  const needsReadOnly =
    own && !checking && routeName === DOCUMENTS && routeParams?.readOnly !== true;

  useEffect(() => {
    if (needsReadOnly) setParams?.({ readOnly: true, title: 'My Documents' });
  }, [needsReadOnly, setParams]);

  if (!guarded || !own) return <>{children}</>;
  if (checking) {
    return (
      <p role="status" style={noticeStyle}>
        Checking your access...
      </p>
    );
  }
  if (notes || (needsReadOnly && typeof setParams !== 'function')) {
    return <Notice title="This page isn't available for your role." testId="own-record-refused" />;
  }
  if (needsReadOnly) {
    return (
      <p role="status" style={noticeStyle}>
        Loading...
      </p>
    );
  }
  return <>{children}</>;
}
