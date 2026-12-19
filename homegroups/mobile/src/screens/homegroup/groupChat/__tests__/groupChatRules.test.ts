import {
  buildOptimisticMessage,
  canLoadEarlier,
  findMentionedUserIds,
  formatDuration,
  formatFileSize,
  isMentionOf,
  othersTyping,
  reactionEmoji,
  shouldLoadEarlierOnDrag,
  splitMessageText,
  tempMessageId,
  totalReactions,
  typingLabel,
  unreadFromOthers,
} from '../groupChatRules';
import type {ChatMessage} from '../../../../models/ChatModel';

const message = (fields: Partial<ChatMessage>): ChatMessage => ({
  id: 'm',
  groupId: 'g',
  senderId: 'x',
  senderName: 'X',
  sentAt: 0,
  ...fields,
});

describe('reactions', () => {
  it('maps a reaction name to its emoji, defaulting to thumbs up', () => {
    expect(reactionEmoji('heart')).toBe('❤️');
    expect(reactionEmoji('unknown')).toBe('👍');
  });

  it('counts every user across reactions', () => {
    expect(totalReactions({heart: ['a', 'b'], sad: [], wow: ['c']})).toBe(3);
    expect(totalReactions(undefined)).toBe(0);
  });
});

describe('findMentionedUserIds', () => {
  const members = [
    {id: 'a1', name: 'Alice'},
    {id: 'b1', name: 'Bob Smith'},
  ];

  it('resolves a trailing mention case-insensitively, once', () => {
    expect(findMentionedUserIds('hi @alice', members)).toEqual(['a1']);
    expect(findMentionedUserIds('@Bob Smith', members)).toEqual(['b1']);
  });

  it('swallows the words after a mention, so they do not resolve', () => {
    expect(findMentionedUserIds('@Alice see you', members)).toEqual([]);
  });

  it('returns nothing without mentions', () => {
    expect(findMentionedUserIds('hello', members)).toEqual([]);
  });
});

describe('splitMessageText', () => {
  it('classifies mentions, links and text, keeping the duplicate groups', () => {
    expect(splitMessageText('hi @Bo see https://a.org ok')).toEqual([
      {kind: 'text', value: 'hi '},
      {kind: 'mention', value: '@Bo'},
      {kind: 'text', value: 'Bo'},
      {kind: 'text', value: ' see '},
      {kind: 'url', value: 'https://a.org'},
      {kind: 'url', value: 'https://a.org'},
      {kind: 'text', value: ' ok'},
    ]);
  });

  it('returns no parts for empty text', () => {
    expect(splitMessageText('')).toEqual([]);
  });
});

describe('isMentionOf', () => {
  const members = [{id: 'u1', name: 'Me'}];
  it('is true when the mention names the given member, ignoring case', () => {
    expect(isMentionOf('@me', members, 'u1')).toBe(true);
    expect(isMentionOf('@Me', members, 'u2')).toBe(false);
    expect(isMentionOf('@You', members, 'u1')).toBe(false);
    expect(isMentionOf('@Me', members, undefined)).toBe(false);
  });
});

describe('typing', () => {
  const at = (ms: number) => ({toMillis: () => ms});

  it('lists others typing within the last 6 seconds', () => {
    const map = {
      me: {name: 'Me', at: at(1000)},
      a: {name: 'Alice', at: at(1000)},
      b: {name: 'Bob', at: at(1000 - 6000)},
      c: {name: 'Cy', at: null},
    };
    expect(othersTyping(map, 'me', 1000)).toEqual(['Alice']);
    expect(othersTyping(undefined, 'me', 1000)).toEqual([]);
  });

  it('labels one or two typers', () => {
    expect(typingLabel(['Alice'])).toBe('Alice is typing...');
    expect(typingLabel(['A', 'B', 'C'])).toBe('A, B are typing...');
  });
});

describe('unreadFromOthers', () => {
  it("keeps others' messages the user has not read", () => {
    const list = [
      message({id: '1', senderId: 'o'}),
      message({id: '2', senderId: 'o', readBy: {me: true}}),
      message({id: '3', senderId: 'me'}),
      message({id: '4', senderId: 'o', readBy: {x: true}}),
    ];
    expect(unreadFromOthers(list, 'me').map(m => m.id)).toEqual(['1', '4']);
  });
});

describe('formatting', () => {
  it('formats file sizes', () => {
    expect(formatFileSize(500)).toBe('500 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('formats durations as m:ss', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(600.7)).toBe('10:00');
  });
});

describe('loading earlier', () => {
  it('needs a full page of 20 messages', () => {
    expect(canLoadEarlier(19)).toBe(false);
    expect(canLoadEarlier(20)).toBe(true);
  });

  it('loads on a drag from the top when idle', () => {
    expect(shouldLoadEarlierOnDrag(0, false, 20)).toBe(true);
    expect(shouldLoadEarlierOnDrag(1, false, 20)).toBe(false);
    expect(shouldLoadEarlierOnDrag(0, true, 20)).toBe(false);
    expect(shouldLoadEarlierOnDrag(-3, false, 19)).toBe(false);
  });
});

describe('optimistic messages', () => {
  it('builds a temp id from the time and a random suffix', () => {
    expect(tempMessageId(42, 0.5)).toBe('temp_42_i');
  });

  it('builds the optimistic message with an optional reply', () => {
    const replyingTo = message({id: 'r', senderName: 'Ann', text: undefined});
    const built = buildOptimisticMessage({
      id: 't',
      groupId: 'g',
      user: {uid: 'me', displayName: null, photoURL: null},
      text: 'hi',
      sentAt: 7,
      replyingTo,
      mentionedUserIds: ['a'],
    });
    expect(built).toEqual({
      id: 't',
      groupId: 'g',
      senderId: 'me',
      senderName: 'Anonymous',
      senderPhotoURL: undefined,
      text: 'hi',
      sentAt: 7,
      readBy: {me: true},
      attachments: [],
      reactions: {},
      replyTo: {messageId: 'r', senderName: 'Ann', text: ''},
      isSystemMessage: false,
      mentionedUserIds: ['a'],
      isOptimistic: true,
    });
  });
});
