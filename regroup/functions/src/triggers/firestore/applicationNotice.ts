import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { houseCollection, notificationCollection, ratsFirestore } from '../../api/firestore';
import { houseStaffRecipients } from '../../util/staffRecipients';

/**
 * Notifies the house's staff when a new resident application is submitted.
 *
 * Fires on: create of houses/{houseId}/applications/{appId}
 * Action:   creates a /notifications/{id} document per recipient, which
 *           triggers `notify` to send the push.
 *
 * Recipients are uids (util/staffRecipients.ts): the owner and manager role
 * records (the tiers the rules let read and decide applications; peer leaders
 * may not, owner decision 2026-11-27) plus the house's superAdminId, never
 * house.adminIds (admins-record ids, not uids).
 */
export const notifyOperatorOnApplication = onDocumentCreated(
  'houses/{houseId}/applications/{appId}',
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const houseId = event.params.houseId;
    const applicantName = (data.applicantName as string) || 'Someone';

    try {
      const houseSnap = await houseCollection.doc(houseId).get();
      if (!houseSnap.exists) return;

      const recipientIds = await houseStaffRecipients(houseId, houseSnap.data(), {
        peerLeaders: false,
      });
      if (recipientIds.length === 0) return;

      const batch = ratsFirestore.batch();
      recipientIds.forEach((userId) => {
        batch.set(notificationCollection.doc(), {
          userId,
          houseId,
          subject: 'New Application Received',
          message: `${applicantName} applied to join your house.`,
          type: 'application-received',
          date: new Date().toISOString(),
          read: false,
        });
      });

      await batch.commit();
      logger.info(
        `notifyOperatorOnApplication: sent ${recipientIds.length} notifications for house ${houseId}`,
      );
    } catch (error) {
      logger.error('notifyOperatorOnApplication: failed to notify staff', {
        houseId,
        error: (error as Error).message,
      });
      throw error;
    }
  },
);
