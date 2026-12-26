import type {DirectMessage} from '../../../types';

/** The signed-in user fields an optimistic message is built from. */
export type Sender = {
  uid: string;
  displayName: string | null;
  photoURL: string | null;
};

/** Messages from the other person that I have not read yet. */
export function unreadFromOthers(
  messages: DirectMessage[],
  uid: string,
): DirectMessage[] {
  return messages.filter(
    msg => msg.senderId !== uid && (!msg.read || !msg.read[uid]),
  );
}

/** A client-only id for an optimistic message. */
export function tempMessageId(now: number, random: number): string {
  return `temp_${now}_${random.toString(36).substr(2, 9)}`;
}

/** The message shown at once while the real send is in flight. */
export function buildOptimisticMessage({
  id,
  threadId,
  sender,
  text,
  replyingTo,
  sentAt,
}: {
  id: string;
  threadId: string;
  sender: Sender;
  text: string;
  replyingTo: DirectMessage | null;
  sentAt: number;
}): DirectMessage & {isOptimistic?: boolean} {
  return {
    id,
    threadId,
    senderId: sender.uid,
    senderName: sender.displayName || 'Anonymous',
    senderPhotoURL: sender.photoURL || undefined,
    text,
    sentAt,
    read: {[sender.uid]: true},
    attachments: [],
    reactions: {},
    replyTo: replyingTo
      ? {
          messageId: replyingTo.id,
          senderName: replyingTo.senderName,
          text: replyingTo.text || '',
        }
      : null,
    isOptimistic: true,
  };
}

/** Only the sender may delete a message. */
export function canDeleteSelected(
  messages: DirectMessage[],
  selectedId: string | null,
  uid: string | undefined,
): boolean {
  return !!messages.find(m => m.id === selectedId && m.senderId === uid);
}

/** Only the other person's messages can be reported. */
export function canReportSelected(
  messages: DirectMessage[],
  selectedId: string | null,
  uid: string | undefined,
): boolean {
  return !!messages.find(m => m.id === selectedId && m.senderId !== uid);
}

/** A drag that starts at (or past) the top loads earlier messages. */
export function startsAtTop(offsetY: number): boolean {
  return offsetY <= 0;
}
