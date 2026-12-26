import type {GroupMember} from '../../../types';
import type {SponsorSettings} from '../../../types/sponsorship';

/** Shape returned by getCrossGroupSponsors callable. */
export interface CrossGroupSponsor {
  userId: string;
  displayName: string;
  sobrietyDate?: string | null;
  bio?: string;
  requirements?: string[];
  isAvailable: boolean;
  groupId: string;
  groupName: string;
  photoUrl?: string | null;
}

export type SponsorViewMode = 'this_group' | 'my_groups';

/** A list row: a member, plus its source group name in My Groups mode. */
export type SponsorListItem = GroupMember & {_groupName?: string};

/**
 * Adapts a CrossGroupSponsor into the GroupMember shape expected by
 * the sponsor card. Non-applicable fields are left blank.
 */
export const crossGroupSponsorToMember = (
  s: CrossGroupSponsor,
): SponsorListItem => ({
  id: s.userId,
  groupId: s.groupId,
  userId: s.userId,
  name: s.displayName,
  photoUrl: s.photoUrl ?? undefined,
  sobrietyDate: s.sobrietyDate ?? undefined,
  showSobrietyDate: s.sobrietyDate != null, // server already filters by privacy; this is defense-in-depth
  joinedAt: new Date(0),
  sponsorSettings: {
    isAvailable: true,
    bio: s.bio,
    requirements: s.requirements,
  } as SponsorSettings,
  // Extra field used to display the source group in cross-group mode
  _groupName: s.groupName,
});

/** Whether `uid` is the sponsee of an active sponsorship in `groupId`. */
export const hasActiveSponsorIn = (
  sponsorships: ReadonlyArray<{
    groupId: string;
    sponseeId: string;
    status: string;
  }>,
  groupId: string,
  uid: string | undefined,
) =>
  sponsorships.some(
    s => s.groupId === groupId && s.sponseeId === uid && s.status === 'active',
  );

export const isSponsorAvailable = (settings: SponsorSettings | undefined) =>
  settings?.isAvailable ?? false;

/** Members offering to sponsor, without the signed-in user. */
export const availableSponsorsOf = <T extends GroupMember>(
  members: T[],
  uid: string | undefined,
) =>
  members.filter(
    member =>
      isSponsorAvailable(member.sponsorSettings) && member.userId !== uid,
  );

/** Cross-group sponsors without the signed-in user. */
export const crossGroupSponsorsWithout = (
  sponsors: CrossGroupSponsor[],
  uid: string | undefined,
) => sponsors.filter(s => s.userId !== uid);

/**
 * The group a request goes to: in cross-group mode, the sponsor's own group
 * (the first one listed for that user), else the route group.
 */
export const requestTargetGroupId = (
  viewMode: SponsorViewMode,
  selectedSponsor: SponsorListItem,
  crossGroupSponsors: CrossGroupSponsor[],
  groupId: string,
) =>
  viewMode === 'my_groups' && selectedSponsor._groupName
    ? crossGroupSponsors.find(s => s.userId === selectedSponsor.userId)
        ?.groupId ?? groupId
    : groupId;

/** The Request Failed alert body for a rejected request. */
export const requestFailureMessage = (error: unknown): string =>
  typeof error === 'string'
    ? error
    : (error as {message?: string} | null | undefined)?.message ||
      'Failed to send sponsorship request. Please try again.';

export const sponsorKey = (item: SponsorListItem) =>
  `${item.id}-${item._groupName ?? ''}`;
