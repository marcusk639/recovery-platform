import {
  buildOptimisticMessage,
  canDeleteSelected,
  canReportSelected,
  startsAtTop,
  tempMessageId,
  unreadFromOthers,
} from '../directMessageRules';
import type {DirectMessage} from '../../../../types';

const ME = 'me-uid';
const msg = (id: string, fields: Partial<DirectMessage> = {}) =>
  ({
    id,
    threadId: 't1',
    senderId: 'peer-uid',
    senderName: 'Test Peer',
    text: `fixture ${id}`,
    sentAt: 1,
    read: {},
    ...fields,
  } as DirectMessage);

describe('unreadFromOthers', () => {
  it('keeps only the other person’s messages I have not read', () => {
    const messages = [
      msg('unread'),
      msg('mine', {senderId: ME}),
      msg('seen', {read: {[ME]: true}}),
      msg('false', {read: {[ME]: false}}),
      msg('noMap', {read: undefined as any}),
      msg('peerOnly', {read: {'peer-uid': true}}),
    ];

    expect(unreadFromOthers(messages, ME).map(m => m.id)).toEqual([
      'unread',
      'false',
      'noMap',
      'peerOnly',
    ]);
  });

  it('returns nothing for no messages', () => {
    expect(unreadFromOthers([], ME)).toEqual([]);
  });
});

describe('tempMessageId', () => {
  it('joins the time and up to nine base-36 digits of the random number', () => {
    expect(tempMessageId(1700000000000, 0.5)).toBe('temp_1700000000000_i');
    expect(tempMessageId(5, 0.123456789)).toMatch(/^temp_5_[a-z0-9]{9}$/);
  });

  it('has an empty random part for 0', () => {
    expect(tempMessageId(5, 0)).toBe('temp_5_');
  });
});

describe('buildOptimisticMessage', () => {
  const base = {
    id: 'temp_1',
    threadId: 't1',
    text: 'hello',
    replyingTo: null,
    sentAt: 42,
  };

  it('builds an unsent, self-read message from the sender', () => {
    expect(
      buildOptimisticMessage({
        ...base,
        sender: {uid: ME, displayName: 'Test Me', photoURL: 'https://x.test'},
      }),
    ).toEqual({
      id: 'temp_1',
      threadId: 't1',
      senderId: ME,
      senderName: 'Test Me',
      senderPhotoURL: 'https://x.test',
      text: 'hello',
      sentAt: 42,
      read: {[ME]: true},
      attachments: [],
      reactions: {},
      replyTo: null,
      isOptimistic: true,
    });
  });

  it.each([null, ''])('names a sender with display name %j Anonymous', name => {
    const m = buildOptimisticMessage({
      ...base,
      sender: {uid: ME, displayName: name, photoURL: ''},
    });
    expect(m.senderName).toBe('Anonymous');
    expect(m.senderPhotoURL).toBeUndefined();
  });

  it('quotes the replied-to message, with empty text when it has none', () => {
    const sender = {uid: ME, displayName: 'Test Me', photoURL: null};
    expect(
      buildOptimisticMessage({...base, sender, replyingTo: msg('m1')}).replyTo,
    ).toEqual({messageId: 'm1', senderName: 'Test Peer', text: 'fixture m1'});
    expect(
      buildOptimisticMessage({
        ...base,
        sender,
        replyingTo: msg('m2', {text: undefined}),
      }).replyTo,
    ).toEqual({messageId: 'm2', senderName: 'Test Peer', text: ''});
  });
});

describe('canDeleteSelected / canReportSelected', () => {
  const messages = [msg('theirs'), msg('mine', {senderId: ME})];

  it('lets me delete only my own selected message', () => {
    expect(canDeleteSelected(messages, 'mine', ME)).toBe(true);
    expect(canDeleteSelected(messages, 'theirs', ME)).toBe(false);
  });

  it('lets me report only the other person’s selected message', () => {
    expect(canReportSelected(messages, 'theirs', ME)).toBe(true);
    expect(canReportSelected(messages, 'mine', ME)).toBe(false);
  });

  it('allows neither with no selection or an unknown id', () => {
    for (const id of [null, 'missing']) {
      expect(canDeleteSelected(messages, id, ME)).toBe(false);
      expect(canReportSelected(messages, id, ME)).toBe(false);
    }
  });

  it('signed out: nothing is mine, so everything is reportable', () => {
    expect(canDeleteSelected(messages, 'mine', undefined)).toBe(false);
    expect(canReportSelected(messages, 'mine', undefined)).toBe(true);
  });
});

describe('startsAtTop', () => {
  it.each([
    [-10, true],
    [0, true],
    [0.5, false],
    [1, false],
  ])('offset %p -> %p', (y, expected) => {
    expect(startsAtTop(y)).toBe(expected);
  });
});
