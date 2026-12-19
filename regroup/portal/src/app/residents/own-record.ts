// A peer leader looking at their own resident record (decision D26, with the
// rules' D24): the staff notes and staff document tools about themselves are not
// theirs. They get their own documents, read-only, as the phone's GuestHome gives
// them ("My Documents"). Mirrors GuestHome's peerLeaderOwnRecord: anyone below
// the full view (owner, manager) whose account is the resident's.
import { useSelector } from 'react-redux';
import { useHouseAccess } from '../useHouseAccess';

type View = 'full' | 'limited' | 'checking';

export const isPeerLeaderOwnRecord = (view: View, guestUserId: unknown, uid: unknown): boolean =>
  view !== 'full' && typeof uid === 'string' && uid !== '' && guestUserId === uid;

export function usePeerLeaderOwnRecord(
  houseId: string,
  guest: { userId?: unknown } | null | undefined,
) {
  const { view } = useHouseAccess(houseId);
  const uid = useSelector((state: any) => state.user.user?.id) as string | undefined;
  return { own: isPeerLeaderOwnRecord(view, guest?.userId, uid), checking: view === 'checking' };
}

// The params the Documents screen opens with from a resident's record.
export function documentsParams(
  houseId: string,
  guest: { id: string; firstName?: string },
  own: boolean,
) {
  return own
    ? { houseId, guestId: guest.id, title: 'My Documents', readOnly: true }
    : { houseId, guestId: guest.id, title: `${guest.firstName ?? ''} Documents` };
}
