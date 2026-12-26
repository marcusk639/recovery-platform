/** Pure rules behind TreasurerHandoffScreen. */

export interface Member {
  id: string;
  userId: string;
  displayName: string;
  role?: string;
}

export interface PendingHandoff {
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  initiatedAt: any;
  message?: string;
}

/** Whether `uid` is listed in the group's treasurers (false for no group). */
export function isGroupTreasurer(
  group: {treasurers?: string[]} | null | undefined,
  uid: string | undefined,
): boolean {
  return group?.treasurers?.includes(uid || '') || false;
}

/** Members whose display name contains the query, case-insensitively. */
export function filterMembersByName(
  members: Member[],
  searchQuery: string,
): Member[] {
  if (!searchQuery) return members;
  const needle = searchQuery.toLowerCase();
  return members.filter(m => m.displayName.toLowerCase().includes(needle));
}

/** The name shown for a member: users displayName, member name, fallback. */
export function memberDisplayName(
  userData: {displayName?: string} | undefined,
  memberData: {name?: string},
): string {
  return userData?.displayName || memberData.name || 'Unknown Member';
}

/** The optional handoff message as sent: trimmed, or undefined when blank. */
export function handoffMessage(message: string): string | undefined {
  return message.trim() || undefined;
}

/** The alert text for a failed callable: its message, else the fallback. */
export function errorText(error: any, fallback: string): string {
  return error.message || fallback;
}

/** The member list's empty-state text. */
export function emptyMembersText(searchQuery: string): string {
  return searchQuery
    ? 'No members found matching your search.'
    : 'No other members in this group.';
}
