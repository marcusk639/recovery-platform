import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import type {Timestamp} from '../types/schema';

/** Fields a sponsee supplies when asking a sponsor for sponsorship. */
export interface NewSponsorshipRequest {
  sponsorId: string;
  sponseeId: string;
  sponseeName: string;
  message: string;
}

/** A sponsorship request as stored, read back after it was written. */
export interface StoredSponsorshipRequest {
  id: string;
  sponsorId: string;
  sponseeId: string;
  sponseeName: string;
  message: string;
  status: string;
  createdAt: Timestamp;
}

const sponsorshipRequests = (groupId: string) =>
  collection(getFirestore(), 'groups', groupId, 'sponsorshipRequests');

/**
 * Sponsorship-request model — Firestore data access for
 * `groups/{groupId}/sponsorshipRequests`. Slices must not call Firestore
 * directly. Errors propagate unchanged.
 */
export class SponsorshipRequestModel {
  /**
   * Whether the sponsee already has an active sponsorship, or a pending
   * request, in the group. Both are read in parallel.
   */
  static async getSponseeStanding(
    groupId: string,
    sponseeId: string,
  ): Promise<{hasActiveSponsorship: boolean; hasPendingRequest: boolean}> {
    const [activeSponsorship, pendingRequest] = await Promise.all([
      getDocs(
        query(
          collection(getFirestore(), 'sponsorships'),
          where('groupId', '==', groupId),
          where('sponseeId', '==', sponseeId),
          where('status', '==', 'active'),
        ),
      ),
      getDocs(
        query(
          sponsorshipRequests(groupId),
          where('sponseeId', '==', sponseeId),
          where('status', '==', 'pending'),
        ),
      ),
    ]);
    return {
      hasActiveSponsorship: !activeSponsorship.empty,
      hasPendingRequest: !pendingRequest.empty,
    };
  }

  /**
   * Writes a pending request, then re-reads it so the server timestamp is
   * resolved. Returns the stored request, or null when the re-read finds no
   * data (the request has still been written).
   */
  static async createSponsorshipRequest(
    groupId: string,
    fields: NewSponsorshipRequest,
  ): Promise<StoredSponsorshipRequest | null> {
    const requestRef = doc(sponsorshipRequests(groupId));
    await setDoc(requestRef, {
      id: requestRef.id,
      sponsorId: fields.sponsorId,
      sponseeId: fields.sponseeId,
      sponseeName: fields.sponseeName,
      message: fields.message,
      status: 'pending',
      createdAt: serverTimestamp(),
    });

    const createdDoc = await getDoc(requestRef);
    const data = createdDoc.data();
    if (!data) {
      return null;
    }
    return {
      id: createdDoc.id,
      sponsorId: data.sponsorId,
      sponseeId: data.sponseeId,
      sponseeName: data.sponseeName,
      message: data.message,
      status: data.status,
      createdAt: data.createdAt,
    };
  }

  /** A sponsorship request's data, or undefined when it does not exist. */
  static async getSponsorshipRequest(groupId: string, requestId: string) {
    const requestDoc = await getDoc(
      doc(sponsorshipRequests(groupId), requestId),
    );
    return requestDoc.data();
  }

  static async setSponsorshipRequestStatus(
    groupId: string,
    requestId: string,
    status: 'accepted' | 'rejected',
  ): Promise<void> {
    await updateDoc(doc(sponsorshipRequests(groupId), requestId), {status});
  }
}
