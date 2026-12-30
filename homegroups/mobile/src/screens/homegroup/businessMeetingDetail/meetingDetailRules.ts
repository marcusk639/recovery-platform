import type {
  AgendaItem,
  BusinessMeeting,
} from '../../../types/domain/business-meeting';

type MeetingStatus = BusinessMeeting['status'];
type NamedMember = {id: string; userId?: string; name?: string};

/** The sections open when the screen first renders. */
export const INITIAL_EXPANDED_SECTIONS = ['agenda', 'attendance'];

export function isGroupAdmin(
  group: {admins?: string[]} | undefined,
  uid: string,
): boolean {
  return group?.admins?.includes(uid) || false;
}

/** A copy of `expanded` with `section` opened or closed. */
export function toggleSection(
  expanded: Set<string>,
  section: string,
): Set<string> {
  const next = new Set(expanded);
  if (next.has(section)) {
    next.delete(section);
  } else {
    next.add(section);
  }
  return next;
}

/** "Wednesday, March 4, 2026". */
export function formatMeetingDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** "19:05" -> "7:05 PM". */
export function formatMeetingTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
}

export function statusColor(status: MeetingStatus): string {
  switch (status) {
    case 'scheduled':
      return '#2196F3';
    case 'in_progress':
      return '#FF9800';
    case 'completed':
      return '#4CAF50';
    case 'cancelled':
      return '#F44336';
    default:
      return '#9E9E9E';
  }
}

export function statusLabel(status: MeetingStatus): string {
  switch (status) {
    case 'scheduled':
      return 'Scheduled';
    case 'in_progress':
      return 'In Progress';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

/** The uid a member is recorded under in a meeting's attendees. */
export function attendeeId(member: NamedMember): string {
  return member.userId || member.id;
}

/** The name of the member with this uid or member id, or "Unknown". */
export function memberName(members: NamedMember[], userId: string): string {
  const member = members.find(m => m.userId === userId || m.id === userId);
  return member?.name || 'Unknown';
}

/** The attendee list with `userId` added, or removed if already present. */
export function toggleAttendee(
  attendees: string[] | undefined,
  userId: string,
): string[] {
  const current = attendees || [];
  return current.includes(userId)
    ? current.filter(id => id !== userId)
    : [...current, userId];
}

export function agendaTypeLabel(type: AgendaItem['type']): string {
  switch (type) {
    case 'old_business':
      return 'Old Business';
    case 'new_business':
      return 'New Business';
    case 'report':
      return 'Report';
    case 'election':
      return 'Election';
    default:
      return 'Other';
  }
}

export function agendaStatusIcon(status: AgendaItem['status']) {
  switch (status) {
    case 'completed':
      return 'check-circle';
    case 'in_progress':
      return 'progress-clock';
    case 'tabled':
      return 'table-arrow-right';
    default:
      return 'circle-outline';
  }
}

/** The meeting date as epoch milliseconds, for navigation params. */
export function meetingDateMillis(date: Date | string | number): number {
  return date instanceof Date ? date.getTime() : new Date(date).getTime();
}
