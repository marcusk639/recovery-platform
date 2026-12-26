import {format} from 'date-fns';
import {ConscienceVoteDocument} from '../../../types/schema';

type ConscienceResult = NonNullable<ConscienceVoteDocument['result']>;

/** Whether this user may start and close votes: a group admin. */
export const isConscienceAdmin = (
  group: {admins?: string[]} | undefined,
  uid: string | undefined,
): boolean => group?.admins?.includes(uid || '') ?? false;

/** A vote date in the device's zone, or 'Unknown date' if unparseable. */
export const formatVoteDate = (timestamp: any): string => {
  try {
    const date =
      typeof timestamp?.toDate === 'function'
        ? timestamp.toDate()
        : new Date(timestamp);
    return format(date, 'MMM d, yyyy h:mm a');
  } catch {
    return 'Unknown date';
  }
};

/** Open and closed votes, each in query order; other statuses are dropped. */
export const splitVotes = (votes: ConscienceVoteDocument[]) => ({
  openVotes: votes.filter(v => v.status === 'open'),
  closedVotes: votes.filter(v => v.status === 'closed'),
});

/** An option's count and its rounded share of totalVotes (or of 1 if 0). */
export const optionTally = (result: ConscienceResult, option: string) => {
  const count = result.counts[option] ?? 0;
  const total = result.totalVotes || 1;
  const pct = Math.round((count / total) * 100);
  return {count, pct};
};
