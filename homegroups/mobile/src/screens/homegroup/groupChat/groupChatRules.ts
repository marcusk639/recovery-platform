import type {ChatMessage} from '../../../models/ChatModel';

export const REACTIONS = [
  {emoji: '👍', name: 'thumbsup'},
  {emoji: '❤️', name: 'heart'},
  {emoji: '😂', name: 'laugh'},
  {emoji: '😮', name: 'wow'},
  {emoji: '😢', name: 'sad'},
  {emoji: '😡', name: 'angry'},
];

export type NamedMember = {id: string; name: string};

export function reactionEmoji(name: string): string {
  return REACTIONS.find(r => r.name === name)?.emoji || '👍';
}

export function totalReactions(
  reactions: Record<string, string[]> | undefined,
): number {
  return reactions
    ? Object.values(reactions).reduce((sum, users) => sum + users.length, 0)
    : 0;
}

/**
 * Member ids mentioned in an outgoing message. The pattern also matches
 * spaces, so a mention only resolves when nothing follows the name.
 */
export function findMentionedUserIds(
  text: string,
  members: NamedMember[],
): string[] {
  const ids: string[] = [];
  const mentionRegex = /@([a-zA-Z0-9_\s.]+)/g;
  const memberMap = new Map(members.map(m => [m.name.toLowerCase(), m.id]));
  let match;
  while ((match = mentionRegex.exec(text)) !== null) {
    const id = memberMap.get(match[1].trim().toLowerCase());
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

export type MessageTextPart = {kind: 'mention' | 'url' | 'text'; value: string};

const URL_PATTERN = /(https?:\/\/[^\s]+)/g;

/**
 * Splits message text for display. The split pattern's nested capture groups
 * add a mention's bare name and a second copy of each link as extra parts.
 */
export function splitMessageText(text: string): MessageTextPart[] {
  if (!text) {
    return [];
  }
  const pattern = new RegExp(
    `(${/@(\S+)/.source})|(${URL_PATTERN.source})`,
    'g',
  );
  return text
    .split(pattern)
    .filter(part => part !== undefined && part !== '')
    .map(value => {
      if (/^@(\S+)$/.test(value)) {
        return {kind: 'mention', value};
      }
      return {kind: value.match(URL_PATTERN) ? 'url' : 'text', value};
    });
}

/** Whether a rendered "@name" names the member with id `uid`. */
export function isMentionOf(
  mention: string,
  members: NamedMember[],
  uid: string | undefined,
): boolean {
  const name = mention.slice(1).toLowerCase();
  return members.some(m => m.name.toLowerCase() === name && m.id === uid);
}

export type TypingMap = Record<
  string,
  {name: string; at?: {toMillis(): number} | null}
>;

const TYPING_FRESH_MS = 6000;

export function othersTyping(
  typing: TypingMap | undefined,
  uid: string,
  now: number,
): string[] {
  return Object.entries(typing || {})
    .filter(
      ([id, val]) =>
        id !== uid && val.at && now - val.at.toMillis() < TYPING_FRESH_MS,
    )
    .map(([, val]) => val.name);
}

export function typingLabel(names: string[]): string {
  return names.length === 1
    ? `${names[0]} is typing...`
    : `${names.slice(0, 2).join(', ')} are typing...`;
}

export function unreadFromOthers(
  messages: ChatMessage[],
  uid: string,
): ChatMessage[] {
  return messages.filter(
    msg => msg.senderId !== uid && (!msg.readBy || !msg.readBy[uid]),
  );
}

export function formatFileSize(sizeInBytes: number): string {
  if (sizeInBytes < 1024) {
    return `${sizeInBytes} B`;
  } else if (sizeInBytes < 1024 * 1024) {
    return `${(sizeInBytes / 1024).toFixed(1)} KB`;
  }
  return `${(sizeInBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(durationInSeconds: number): string {
  const minutes = Math.floor(durationInSeconds / 60);
  const seconds = Math.floor(durationInSeconds % 60);
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

export function formatMessageTime(sentAt: number | undefined): string {
  return sentAt
    ? new Date(sentAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
}

const EARLIER_PAGE_SIZE = 20;

export function canLoadEarlier(messageCount: number): boolean {
  return messageCount >= EARLIER_PAGE_SIZE;
}

export function shouldLoadEarlierOnDrag(
  offsetY: number,
  loadingEarlier: boolean,
  messageCount: number,
): boolean {
  return offsetY <= 0 && !loadingEarlier && canLoadEarlier(messageCount);
}

export function tempMessageId(now: number, random: number): string {
  return `temp_${now}_${random.toString(36).slice(2, 11)}`;
}

type Sender = {
  uid: string;
  displayName: string | null;
  photoURL?: string | null;
};

export function buildOptimisticMessage(input: {
  id: string;
  groupId: string;
  user: Sender;
  text: string;
  sentAt: number;
  replyingTo: ChatMessage | null;
  mentionedUserIds: string[];
}): ChatMessage {
  const {user, replyingTo} = input;
  return {
    id: input.id,
    groupId: input.groupId,
    senderId: user.uid,
    senderName: user.displayName || 'Anonymous',
    senderPhotoURL: user.photoURL || undefined,
    text: input.text,
    sentAt: input.sentAt,
    readBy: {[user.uid]: true},
    attachments: [],
    reactions: {},
    replyTo: replyingTo
      ? {
          messageId: replyingTo.id,
          senderName: replyingTo.senderName,
          text: replyingTo.text || '',
        }
      : undefined,
    isSystemMessage: false,
    mentionedUserIds: input.mentionedUserIds,
    isOptimistic: true,
  };
}
