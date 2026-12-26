import type {GroupMember, ServicePosition} from '../../../types';

/** Whole years since the date, by the 365.25-day average year. */
export const calculateSobrietyYears = (dateString?: string): number | null => {
  if (!dateString) return null;

  const sobrietyDate = new Date(dateString);
  const today = new Date();
  const yearInMs = 365.25 * 24 * 60 * 60 * 1000; // Average year including leap years
  const diffInMs = today.getTime() - sobrietyDate.getTime();
  return Math.floor(diffInMs / yearInMs);
};

export const formatSobrietyDate = (dateString?: string): string => {
  if (!dateString) return 'Not set';

  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return 'Invalid date';
  }
};

// Helper function to get initials from name
export const getInitials = (name: string): string => {
  if (!name) return '?';

  const parts = name.trim().split(' ');
  if (parts.length === 1) {
    return parts[0].charAt(0).toUpperCase();
  }

  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

/** Each member's service positions, keyed by member document id. */
export const buildMemberPositions = (
  members: GroupMember[],
  servicePositions: ServicePosition[],
): Record<string, ServicePosition[]> => {
  const result: Record<string, ServicePosition[]> = {};
  members.forEach(member => {
    result[member.id] = servicePositions.filter(
      position => position.currentHolderId === member.id,
    );
  });
  return result;
};

/** Members whose own `position` field is set, for the header section. */
export const membersWithPosition = (members: GroupMember[]): GroupMember[] =>
  members.filter((member: GroupMember) => member.position);
