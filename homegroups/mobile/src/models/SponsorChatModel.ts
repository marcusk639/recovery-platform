import firestore from '@react-native-firebase/firestore';
import type {SponsorChatMessage} from '../types/sponsorship';
import {logger} from '../utils/logger';

/** The chat between a sponsor and sponsee is keyed by their sorted ids. */
const chatMessages = (sponsorId: string, sponseeId: string) =>
  firestore()
    .collection('sponsorChats')
    .doc([sponsorId, sponseeId].sort().join('_'))
    .collection('messages');

/**
 * Sponsor chat model — Firestore data access for
 * `sponsorChats/{chatId}/messages`. Slices must not call Firestore directly.
 * Errors are logged and rethrown unchanged.
 */
export class SponsorChatModel {
  /** The sponsor/sponsee chat, oldest message first. */
  static async getMessages(
    sponsorId: string,
    sponseeId: string,
  ): Promise<SponsorChatMessage[]> {
    try {
      const snapshot = await chatMessages(sponsorId, sponseeId)
        .orderBy('timestamp', 'asc')
        .get();
      return snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          text: data.text,
          senderId: data.senderId,
          timestamp: data.timestamp.toDate(),
          isRead: data.isRead,
        } as SponsorChatMessage;
      });
    } catch (error) {
      logger.error('Error fetching sponsor chat', error);
      throw error;
    }
  }

  /** Adds an unread message to the sponsor/sponsee chat. */
  static async sendMessage(
    sponsorId: string,
    sponseeId: string,
    text: string,
    senderId: string,
  ): Promise<void> {
    try {
      await chatMessages(sponsorId, sponseeId).add({
        text,
        senderId,
        timestamp: firestore.FieldValue.serverTimestamp(),
        isRead: false,
      });
    } catch (error) {
      logger.error('Error sending sponsor chat message', error);
      throw error;
    }
  }
}
