/**
 * Pure logic for MySponsorshipsScreen: mapping Firestore docs to the screen's
 * rows, the groupId-from-path rule, date formatting and error messages.
 */

export interface SponsorshipRequest {
  id: string;
  sponseeId: string;
  sponseeName: string;
  sponsorId: string;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Date;
  groupId: string;
  groupName?: string;
}

export interface SponsorshipRelationship {
  id: string;
  groupId: string;
  groupName?: string;
  sponsorId: string;
  sponsorName: string;
  sponsorPhotoURL?: string;
  sponseeId: string;
  sponseeName: string;
  sponseePhotoURL?: string;
  status: 'active' | 'ended';
  startDate: Date;
}

type DocData = Record<string, any>;

/** An active sponsorships/{id} doc where I am the sponsor. */
export function toSponsorRelationship(
  id: string,
  data: DocData,
): SponsorshipRelationship {
  return {
    id,
    groupId: data.groupId,
    sponsorId: data.sponsorId,
    sponsorName: data.sponsorName || 'You',
    sponseeId: data.sponseeId,
    sponseeName: data.sponseeName || 'Unknown',
    sponseePhotoURL: data.sponseePhotoURL,
    status: 'active',
    startDate: data.startDate?.toDate() || new Date(),
  };
}

/** An active sponsorships/{id} doc where I am the sponsee. */
export function toSponseeRelationship(
  id: string,
  data: DocData,
): SponsorshipRelationship {
  return {
    id,
    groupId: data.groupId,
    sponsorId: data.sponsorId,
    sponsorName: data.sponsorName || 'Unknown',
    sponsorPhotoURL: data.sponsorPhotoURL,
    sponseeId: data.sponseeId,
    sponseeName: data.sponseeName || 'You',
    status: 'active',
    startDate: data.startDate?.toDate() || new Date(),
  };
}

/** The path segment after "groups" (the first segment when there is none). */
export function groupIdFromPath(path: string): string {
  const pathParts = path.split('/');
  const groupIdIndex = pathParts.indexOf('groups') + 1;
  return pathParts[groupIdIndex];
}

/** A pending sponsorshipRequests doc sent to me. */
export function toRequestToMe(
  id: string,
  path: string,
  data: DocData,
  myUid: string,
): SponsorshipRequest {
  const groupId = groupIdFromPath(path);

  return {
    id,
    sponseeId: data.sponseeId,
    sponseeName: data.sponseeName || 'Unknown',
    sponsorId: data.sponsorId || myUid,
    message: data.message || '',
    status: data.status,
    createdAt: data.createdAt?.toDate() || new Date(),
    groupId,
  };
}

/** A pending sponsorshipRequests doc I sent. */
export function toRequestFromMe(
  id: string,
  path: string,
  data: DocData,
): SponsorshipRequest {
  const groupId = groupIdFromPath(path);

  return {
    id,
    sponseeId: data.sponseeId,
    sponseeName: data.sponseeName || 'You',
    sponsorId: data.sponsorId,
    message: data.message || '',
    status: data.status,
    createdAt: data.createdAt?.toDate() || new Date(),
    groupId,
  };
}

/** "Jan 15, 2026" in the device's zone. */
export function formatSponsorshipDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** A thunk rejection as shown to the user: a string as is, else its message. */
export function requestErrorMessage(error: any, fallback: string): string {
  return typeof error === 'string' ? error : error?.message || fallback;
}

/** The other person in a sponsorship, from my side of it. */
export function otherPersonName(
  sponsorship: SponsorshipRelationship,
  isAsSponsor: boolean,
): string {
  return isAsSponsor ? sponsorship.sponseeName : sponsorship.sponsorName;
}
