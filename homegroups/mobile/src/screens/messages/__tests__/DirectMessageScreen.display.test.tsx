/**
 * DirectMessageScreen: header, message order, bubbles, read receipts and
 * timestamps (pinned to several zones).
 */
import {
  ME,
  NOW,
  PEER_NAME,
  THREAD,
  msg,
  mockRouteParams,
  mockSetOptions,
  render,
  setMessagesInStore,
  setUp,
} from '../../../__tests__/directMessageHarness';
import {
  byTestID,
  hasText,
  header,
  list,
  listIds,
  plain,
  texts,
  useZone,
} from '../../../__tests__/directMessageQueries';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();

/** Text rendered inside the bubble for message `id`. */
const bubbleTexts = (root: ReactTestInstance, id: string) =>
  texts(byTestID(root, `chat-message-${id}`)[0]);

describe('header', () => {
  it("titles the screen with the other person's name", async () => {
    await render();

    expect(header().title).toBe(PEER_NAME);
  });

  it('titles the screen undefined when the route has no name', async () => {
    mockRouteParams.otherUserName = undefined;
    await render();

    expect(header().title).toBeUndefined();
  });

  it('shows a blue bell while unmuted', async () => {
    await render();

    expect(header().icon).toEqual(
      expect.objectContaining({name: 'bell', color: '#2196F3', size: 22}),
    );
    expect(header().button.props.style).toEqual({marginRight: 16});
  });

  it('sets only the title and the mute button', async () => {
    await render();

    expect(Object.keys(mockSetOptions.mock.calls.at(-1)![0]).sort()).toEqual([
      'headerRight',
      'title',
    ]);
  });
});

describe('message list', () => {
  it('renders messages in store order, not re-sorted by time', async () => {
    const root = await render();
    setMessagesInStore([
      msg('late', {sentAt: NOW + 60000}),
      msg('early', {sentAt: NOW - 60000}),
      msg('mid', {sentAt: NOW}),
    ]);

    expect(listIds(root)).toEqual(['late', 'early', 'mid']);
    const rendered = root
      .findAll(n => /^chat-message-(?!text-)/.test(n.props.testID ?? ''))
      .map(n => n.props.testID);
    expect([...new Set(rendered)]).toEqual([
      'chat-message-late',
      'chat-message-early',
      'chat-message-mid',
    ]);
  });

  it('is not inverted and keys rows by message id', async () => {
    const root = await render();

    expect(list(root).props.inverted).toBe(false);
    expect(list(root).props.keyExtractor({id: 'k1'})).toBe('k1');
    expect(list(root).props.testID).toBe('dm-message-list');
  });

  it("shows the sender's name and text on the other person's messages", async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);

    expect(bubbleTexts(root, 'm1')).toEqual(
      expect.arrayContaining([PEER_NAME, 'fixture text m1']),
    );
  });

  it('shows no sender name on my own messages', async () => {
    const root = await render();
    setMessagesInStore([msg('m1', {senderId: ME, senderName: 'Test Me'})]);

    expect(bubbleTexts(root, 'm1')).not.toContain('Test Me');
    expect(hasText(root, 'fixture text m1')).toBe(true);
  });

  it('shows the quoted reply on a message that replies', async () => {
    const root = await render();
    setMessagesInStore([
      msg('m2', {
        replyTo: {messageId: 'm1', senderName: 'Quoted Name', text: 'quoted'},
      }),
    ]);

    expect(bubbleTexts(root, 'm2')).toEqual(
      expect.arrayContaining(['Quoted Name', 'quoted']),
    );
  });

  it('shows no loading-earlier spinner at rest', async () => {
    const root = await render();

    expect(list(root).props.ListHeaderComponent).toBeUndefined();
  });

  it('does not select any message at rest', async () => {
    const root = await render();
    setMessagesInStore([msg('m1')]);

    expect(byTestID(root, 'chat-reaction-option-heart')).toHaveLength(0);
    expect(byTestID(root, 'chat-message-option-reply')).toHaveLength(0);
  });
});

describe('read receipts', () => {
  it('shows Read on my message once the other person has read it', async () => {
    const root = await render();
    setMessagesInStore([
      msg('m1', {senderId: ME, read: {[ME]: true, other: true}}),
    ]);

    expect(bubbleTexts(root, 'm1')).toContain('Read');
  });

  it('shows no Read on my message read only by me', async () => {
    const root = await render();
    setMessagesInStore([msg('m1', {senderId: ME, read: {[ME]: true}})]);

    expect(bubbleTexts(root, 'm1')).not.toContain('Read');
  });

  it("never shows Read on the other person's message", async () => {
    const root = await render();
    setMessagesInStore([msg('m1', {read: {[ME]: true, other: true}})]);

    expect(bubbleTexts(root, 'm1')).not.toContain('Read');
  });
});

describe('timestamps', () => {
  // 2026-01-05T15:30:00Z
  it.each([
    ['UTC', '03:30 PM'],
    ['Asia/Tokyo', '12:30 AM'],
    ['America/Chicago', '09:30 AM'],
  ])('shows the local time in %s', async (zone, expected) => {
    useZone(zone);
    const root = await render();
    setMessagesInStore([msg('m1', {threadId: THREAD})]);

    expect(bubbleTexts(root, 'm1').map(plain)).toContain(expected);
  });

  it('shows no time when sentAt is 0', async () => {
    useZone('UTC');
    const root = await render();
    setMessagesInStore([msg('m1', {sentAt: 0})]);

    expect(bubbleTexts(root, 'm1').map(plain)).not.toContain('12:00 AM');
  });
});
