import firestore from '@react-native-firebase/firestore';
import type {
  Sponsorship,
  SponsorshipAnalytics,
  SponsorSettings,
} from '../types/sponsorship';
import {logger} from '../utils/logger';

/** Fields of the sponsorship created when a sponsor accepts a request. */
export interface AcceptedSponsorshipFields {
  groupId: string;
  sponsorId: string;
  sponsorName: string;
  sponseeId: string;
  sponseeName: string;
}

const sponsorships = () => firestore().collection('sponsorships');

/**
 * Sponsorship model — Firestore data access for `sponsorships`, the group
 * analytics subcollections (`challenges`, `solutions`) and the sponsor
 * fields on `users`. Requests live in `SponsorshipRequestModel`, chats in
 * `SponsorChatModel`. Slices must not call Firestore directly.
 *
 * Errors are logged and rethrown unchanged, so callers see the same error.
 * (It does not use modelHelpers' withModelErrorHandling: that module pulls
 * in the Firebase service config at import time.)
 *
 * The older instance-based `SponsorModel` is unused and has drifted from
 * the slice's behavior; nothing here delegates to it.
 */
export class SponsorshipModel {
  /**
   * Every sponsorship in a group, as raw `{id, ...data}`. Date fields are
   * NOT converted: they hold whatever Firestore returned.
   */
  static async getGroupSponsorships(groupId: string): Promise<Sponsorship[]> {
    try {
      return await SponsorshipModel.querySponsorships(groupId);
    } catch (error) {
      logger.error('Error fetching group sponsorships', error);
      throw error;
    }
  }

  /**
   * Success rate, mean completed duration in days, the five most common
   * challenges and the solutions recorded for a group.
   */
  static async getSponsorshipAnalytics(
    groupId: string,
  ): Promise<SponsorshipAnalytics> {
    try {
      const all = await SponsorshipModel.querySponsorships(groupId);

      const successfulSponsorships = all.filter(
        s => s.status === 'completed',
      ).length;
      const successRate =
        all.length > 0 ? (successfulSponsorships / all.length) * 100 : 0;

      const completedSponsorships = all.filter(
        s => s.status === 'completed' && s.endDate,
      );
      const durations = completedSponsorships.map(s => {
        const start = s.startDate.getTime();
        const end = s.endDate!.getTime();
        return (end - start) / (1000 * 60 * 60 * 24);
      });
      const averageDuration =
        durations.length > 0
          ? durations.reduce((a, b) => a + b, 0) / durations.length
          : 0;

      const challengesSnapshot = await firestore()
        .collection('groups')
        .doc(groupId)
        .collection('challenges')
        .get();
      const challenges = challengesSnapshot.docs.map(doc => doc.data());
      const challengeCounts = challenges.reduce((acc, challenge) => {
        acc[challenge.type] = (acc[challenge.type] || 0) + 1;
        return acc;
      }, {});
      const commonChallenges = Object.entries(challengeCounts)
        .map(([challenge, count]) => ({challenge, count}))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      const solutionsSnapshot = await firestore()
        .collection('groups')
        .doc(groupId)
        .collection('solutions')
        .get();
      const solutions = solutionsSnapshot.docs.map(doc => doc.data());
      const solutionSuccessRates = solutions.map(solution => ({
        solution: solution.description,
        successRate: solution.successRate,
      }));

      return {
        successRate,
        averageDuration,
        commonChallenges,
        solutions: solutionSuccessRates,
      };
    } catch (error) {
      logger.error('Error fetching sponsorship analytics', error);
      throw error;
    }
  }

  /** Creates an active sponsorship; returns its new id. */
  static async createSponsorship(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
  ): Promise<string> {
    try {
      const docRef = await sponsorships().add({
        groupId,
        sponsorId,
        sponseeId,
        status: 'active',
        startDate: firestore.FieldValue.serverTimestamp(),
        createdAt: firestore.FieldValue.serverTimestamp(),
        updatedAt: firestore.FieldValue.serverTimestamp(),
      });
      return docRef.id;
    } catch (error) {
      logger.error('Error creating sponsorship', error);
      throw error;
    }
  }

  /** Sets the status; any status but active also stamps endDate. */
  static async updateSponsorshipStatus(
    sponsorshipId: string,
    status: 'active' | 'completed' | 'terminated',
  ): Promise<void> {
    try {
      await sponsorships()
        .doc(sponsorshipId)
        .update({
          status,
          endDate:
            status !== 'active' ? firestore.FieldValue.serverTimestamp() : null,
          updatedAt: firestore.FieldValue.serverTimestamp(),
        });
    } catch (error) {
      logger.error('Error updating sponsorship status', error);
      throw error;
    }
  }

  /** The display name on a user's document, if any. */
  static async getUserDisplayName(userId: string): Promise<string | undefined> {
    try {
      const userDoc = await firestore().collection('users').doc(userId).get();
      return userDoc.data()?.displayName;
    } catch (error) {
      logger.error('Error fetching sponsor profile', error);
      throw error;
    }
  }

  /**
   * Creates the active sponsorship for an accepted request; returns exactly
   * what it wrote, server-timestamp sentinels included.
   */
  static async createAcceptedSponsorship(fields: AcceptedSponsorshipFields) {
    try {
      const sponsorshipRef = sponsorships().doc();
      const sponsorship = {
        id: sponsorshipRef.id,
        groupId: fields.groupId,
        sponsorId: fields.sponsorId,
        sponsorName: fields.sponsorName,
        sponseeId: fields.sponseeId,
        sponseeName: fields.sponseeName,
        status: 'active',
        startDate: firestore.FieldValue.serverTimestamp(),
        createdAt: firestore.FieldValue.serverTimestamp(),
        updatedAt: firestore.FieldValue.serverTimestamp(),
      };
      await sponsorshipRef.set(sponsorship);
      return sponsorship;
    } catch (error) {
      logger.error('Error creating accepted sponsorship', error);
      throw error;
    }
  }

  /**
   * Sets `sponsorSettings.isAvailable` on the user's document, keeping the
   * other settings (defaults when there are none). Returns false, without
   * writing, when the user document has no data.
   */
  static async setSponsorAvailability(
    userId: string,
    isAvailable: boolean,
  ): Promise<boolean> {
    try {
      const userRef = firestore().collection('users').doc(userId);
      const userData = (await userRef.get()).data();
      if (!userData) {
        return false;
      }

      const currentSettings: SponsorSettings = userData.sponsorSettings || {
        isAvailable: false,
        maxSponsees: 3,
        requirements: [],
        bio: '',
      };
      await userRef.update({
        sponsorSettings: {...currentSettings, isAvailable},
      });
      return true;
    } catch (error) {
      logger.error('Error updating sponsor availability', error);
      throw error;
    }
  }

  private static async querySponsorships(groupId: string) {
    const snapshot = await sponsorships().where('groupId', '==', groupId).get();
    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as Sponsorship[];
  }
}
