import firestore from '@react-native-firebase/firestore';
import type {Timestamp} from '../types/schema';
import {logger} from '../utils/logger';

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
  firestore()
    .collection('groups')
    .doc(groupId)
    .collection('sponsorshipRequests');

/**
 * Sponsorship-request model — Firestore data access for
 * `groups/{groupId}/sponsorshipRequests`. Slices must not call Firestore
 * directly. Errors are logged and rethrown unchanged.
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
    try {
      const [activeSponsorship, pendingRequest] = await Promise.all([
        firestore()
          .collection('sponsorships')
          .where('groupId', '==', groupId)
          .where('sponseeId', '==', sponseeId)
          .where('status', '==', 'active')
          .get(),
        sponsorshipRequests(groupId)
          .where('sponseeId', '==', sponseeId)
          .where('status', '==', 'pending')
          .get(),
      ]);
      return {
        hasActiveSponsorship: !activeSponsorship.empty,
        hasPendingRequest: !pendingRequest.empty,
      };
    } catch (error) {
      logger.error('Error checking existing sponsorships', error);
      throw error;
    }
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
    try {
      const requestRef = sponsorshipRequests(groupId).doc();
      await requestRef.set({
        id: requestRef.id,
        sponsorId: fields.sponsorId,
        sponseeId: fields.sponseeId,
        sponseeName: fields.sponseeName,
        message: fields.message,
        status: 'pending',
        createdAt: firestore.FieldValue.serverTimestamp(),
      });

      const createdDoc = await requestRef.get();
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
    } catch (error) {
      logger.error('Error creating sponsorship request', error);
      throw error;
    }
  }

  /** A sponsorship request's data, or undefined when it does not exist. */
  static async getSponsorshipRequest(groupId: string, requestId: string) {
    try {
      const requestDoc = await sponsorshipRequests(groupId)
        .doc(requestId)
        .get();
      return requestDoc.data();
    } catch (error) {
      logger.error('Error fetching sponsorship request', error);
      throw error;
    }
  }

  static async setSponsorshipRequestStatus(
    groupId: string,
    requestId: string,
    status: 'accepted' | 'rejected',
  ): Promise<void> {
    try {
      await sponsorshipRequests(groupId).doc(requestId).update({status});
    } catch (error) {
      logger.error('Error updating sponsorship request', error);
      throw error;
    }
  }
}
