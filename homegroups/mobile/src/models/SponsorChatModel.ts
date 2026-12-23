import {
  addDoc,
  collection,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
} from '@react-native-firebase/firestore';
import type {SponsorChatMessage} from '../types/sponsorship';

/** The chat between a sponsor and sponsee is keyed by their sorted ids. */
const chatMessages = (sponsorId: string, sponseeId: string) =>
  collection(
    getFirestore(),
    'sponsorChats',
    [sponsorId, sponseeId].sort().join('_'),
    'messages',
  );

/**
 * Sponsor chat model — Firestore data access for
 * `sponsorChats/{chatId}/messages`. Slices must not call Firestore directly.
 * Errors propagate unchanged.
 */
export class SponsorChatModel {
  /** The sponsor/sponsee chat, oldest message first. */
  static async getMessages(
    sponsorId: string,
    sponseeId: string,
  ): Promise<SponsorChatMessage[]> {
    const snapshot = await getDocs(
      query(chatMessages(sponsorId, sponseeId), orderBy('timestamp', 'asc')),
    );
    return snapshot.docs.map(messageDoc => {
      const data = messageDoc.data();
      return {
        id: messageDoc.id,
        text: data.text,
        senderId: data.senderId,
        timestamp: data.timestamp.toDate(),
        isRead: data.isRead,
      } as SponsorChatMessage;
    });
  }

  /** Adds an unread message to the sponsor/sponsee chat. */
  static async sendMessage(
    sponsorId: string,
    sponseeId: string,
    text: string,
    senderId: string,
  ): Promise<void> {
    await addDoc(chatMessages(sponsorId, sponseeId), {
      text,
      senderId,
      timestamp: serverTimestamp(),
      isRead: false,
    });
  }
}
