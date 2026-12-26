import type {ElectionDocument} from '../../../types/schema';

type Result = NonNullable<ElectionDocument['result']>;

/** Whether `uid` is listed in the group's admins (a signed-out user is ''). */
export const isGroupAdmin = (
  group: {admins?: string[]} | undefined,
  uid: string | undefined,
): boolean => group?.admins?.includes(uid || '') ?? false;

/** Header badge colour and label for an election status. */
export function statusBadge(status: string): {color: string; label: string} {
  const color =
    status === 'nominations_open'
      ? '#2196F3'
      : status === 'voting_open'
      ? '#4CAF50'
      : '#9E9E9E';
  const label =
    status === 'nominations_open'
      ? 'NOMINATIONS'
      : status === 'voting_open'
      ? 'VOTING'
      : 'CLOSED';
  return {color, label};
}

/** Nominees who have not withdrawn, in stored order. */
export const activeNominees = (election: ElectionDocument) =>
  (election.nominees || []).filter(n => !n.withdrawn);

/** The nominee the signed-in user voted for, if any. */
export const myVoteFor = (
  election: ElectionDocument,
  user: {uid: string} | null,
): string | undefined => (user ? (election.votes || {})[user.uid] : undefined);

/** Whether `uid` is among the active (non-withdrawn) nominees. */
export const isNominee = (
  nominees: ElectionDocument['nominees'],
  uid: string | undefined,
) => nominees.some(n => n.userId === uid);

/**
 * A nominee's vote count and rounded share. With no votes cast the share is
 * taken over 1, so everyone shows 0%.
 */
export function voteShare(result: Result | undefined, userId: string) {
  const count = (result?.counts || {})[userId] ?? 0;
  const total = result?.totalVotes || 1;
  const pct = Math.round((count / total) * 100);
  return {count, pct};
}
