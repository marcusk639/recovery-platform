/**
 * Pure logic for EditMeetingMinutesScreen: labels, new list entries and the
 * saveMeetingMinutes `minutes` payload built from the form fields.
 */
import {format} from 'date-fns';
import type {
  MinutesAgendaEntry,
  MinutesDecisionEntry,
} from '../../../types/schema';

export const OUTCOME_OPTIONS: MinutesAgendaEntry['outcome'][] = [
  'no_action',
  'voted',
  'tabled',
  'information_only',
];

export const VOTE_FIELDS = ['voteFor', 'voteAgainst', 'voteAbstain'] as const;
export type VoteField = (typeof VOTE_FIELDS)[number];

/** The meeting date for the header title, in the device's zone. */
export const minutesDateLabel = (meetingDate: number) =>
  format(new Date(meetingDate), 'MMM d, yyyy');

export const outcomeLabel = (opt: MinutesAgendaEntry['outcome']) =>
  opt.replace(/_/g, ' ');

export const voteLabel = (field: VoteField) =>
  field === 'voteFor' ? 'For' : field === 'voteAgainst' ? 'Against' : 'Abstain';

/** A typed vote count: an integer prefix, or 0. */
export const parseVote = (v: string) => parseInt(v, 10) || 0;

export const newAgendaItem = (now: number): MinutesAgendaEntry => ({
  itemId: `item_${now}`,
  title: '',
  notes: '',
  outcome: 'no_action',
});

export const newDecision = (): MinutesDecisionEntry => ({
  topic: '',
  motionText: '',
  movedBy: '',
  secondedBy: '',
  voteFor: 0,
  voteAgainst: 0,
  voteAbstain: 0,
  passed: true,
});

export interface MinutesFormValues {
  chair: string;
  secretary: string;
  attendanceCount: string;
  memberQuorum: boolean;
  openedAt: string;
  closedAt: string;
  openingPrayer: boolean;
  closingPrayer: boolean;
  openingBalance: string;
  collection7th: string;
  expenses: string;
  closingBalance: string;
  prudentReserve: string;
  treasuryNotes: string;
  agendaItems: MinutesAgendaEntry[];
  decisions: MinutesDecisionEntry[];
  nextMeetingLocation: string;
  announcements: string;
}

/**
 * Truthy when any balance field has text. The prudent reserve and notes do
 * not count on their own.
 */
export const hasTreasuryEntry = (v: MinutesFormValues) =>
  v.openingBalance || v.collection7th || v.expenses || v.closingBalance;

/** The `minutes` object sent to saveMeetingMinutes. */
export function buildMinutesPayload(v: MinutesFormValues) {
  const hasTreasury = hasTreasuryEntry(v);

  return {
    chair: v.chair,
    secretary: v.secretary,
    attendanceCount: parseInt(v.attendanceCount, 10) || 0,
    memberQuorum: v.memberQuorum,
    openedAt: v.openedAt || undefined,
    closedAt: v.closedAt || undefined,
    openingPrayer: v.openingPrayer,
    closingPrayer: v.closingPrayer,
    treasuryReport: hasTreasury
      ? {
          openingBalance: parseFloat(v.openingBalance) || 0,
          collection7thTradition: parseFloat(v.collection7th) || 0,
          expenses: parseFloat(v.expenses) || 0,
          closingBalance: parseFloat(v.closingBalance) || 0,
          prudentReserve: parseFloat(v.prudentReserve) || 0,
          notes: v.treasuryNotes || undefined,
        }
      : undefined,
    agendaItems: v.agendaItems,
    decisions: v.decisions,
    nextMeetingLocation: v.nextMeetingLocation || undefined,
    announcements: v.announcements || undefined,
  };
}
