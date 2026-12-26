/**
 * DirectMessageScreen: the long-press message menu (reactions, delete,
 * report: who may do which), the report modal and the image viewer.
 */
import {showMessage} from 'react-native-flash-message';
import {
  ME,
  THREAD,
  act,
  addReaction,
  deleteMessage,
  mockChildProps,
  mockLogger,
  mockThunks,
  msg,
  render,
  setMessagesInStore,
  setUp,
} from '../../../__tests__/directMessageHarness';
import {
  alertButton,
  alertCalls,
  byTestID,
  has,
  longPress,
  press,
  pressAsync,
} from '../../../__tests__/directMessageQueries';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();

const MINE = msg('mine', {senderId: ME, senderName: 'Test Me'});
const THEIRS = msg('theirs');

async function open(id: string) {
  const root = await render();
  setMessagesInStore([THEIRS, MINE]);
  longPress(root, id);
  return root;
}
const pickerOpen = (root: ReactTestInstance) =>
  has(root, 'chat-reaction-option-thumbsup');

describe('opening the menu', () => {
  it('shows every reaction and Reply on any message', async () => {
    const root = await open('theirs');

    for (const r of ['thumbsup', 'heart', 'laugh', 'wow', 'sad', 'angry']) {
      expect(has(root, `chat-reaction-option-${r}`)).toBe(true);
    }
    expect(has(root, 'chat-message-option-reply')).toBe(true);
  });

  it("offers Report but not Delete on the other person's message", async () => {
    const root = await open('theirs');

    expect(has(root, 'chat-message-option-report')).toBe(true);
    expect(has(root, 'chat-message-option-delete')).toBe(false);
  });

  it('offers Delete but not Report on my own message', async () => {
    const root = await open('mine');

    expect(has(root, 'chat-message-option-delete')).toBe(true);
    expect(has(root, 'chat-message-option-report')).toBe(false);
  });

  it('closes from the backdrop', async () => {
    const root = await open('theirs');
    press(root, 'chat-reaction-picker-backdrop');

    expect(pickerOpen(root)).toBe(false);
  });
});

describe('reactions', () => {
  it('adds the chosen reaction to the selected message and closes', async () => {
    const root = await open('theirs');
    await pressAsync(root, 'chat-reaction-option-heart');

    expect(addReaction).toHaveBeenCalledWith({
      threadId: THREAD,
      messageId: 'theirs',
      reactionType: 'heart',
    });
    expect(pickerOpen(root)).toBe(false);
  });

  it('reacts to my own message too', async () => {
    const root = await open('mine');
    await pressAsync(root, 'chat-reaction-option-thumbsup');

    expect(addReaction).toHaveBeenCalledWith(
      expect.objectContaining({messageId: 'mine', reactionType: 'thumbsup'}),
    );
  });

  it('alerts and keeps the menu open when the reaction fails', async () => {
    mockThunks['dm/addReaction'] = () => Promise.reject(new Error('nope'));
    const root = await open('theirs');
    await pressAsync(root, 'chat-reaction-option-sad');

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to add reaction. Please try again.'],
    ]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error adding reaction',
      expect.any(Error),
    );
    expect(pickerOpen(root)).toBe(true);
  });
});

describe('deleting', () => {
  it('asks for confirmation before deleting', async () => {
    const root = await open('mine');
    await pressAsync(root, 'chat-message-option-delete');

    expect(alertCalls()).toHaveLength(1);
    const [title, body, buttons] = alertCalls()[0];
    expect(title).toBe('Delete Message');
    expect(body).toBe('Are you sure you want to delete this message?');
    expect(buttons.map((b: any) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Delete', 'destructive'],
    ]);
    expect(deleteMessage).not.toHaveBeenCalled();
  });

  it('Cancel closes the menu without deleting', async () => {
    const root = await open('mine');
    await pressAsync(root, 'chat-message-option-delete');
    act(() => alertButton(0, 'Cancel').onPress());

    expect(deleteMessage).not.toHaveBeenCalled();
    expect(pickerOpen(root)).toBe(false);
  });

  it('Delete deletes the selected message, confirms and closes', async () => {
    const root = await open('mine');
    await pressAsync(root, 'chat-message-option-delete');
    await act(async () => {
      await alertButton(0, 'Delete').onPress();
    });

    expect(deleteMessage).toHaveBeenCalledWith({
      threadId: THREAD,
      messageId: 'mine',
    });
    expect(showMessage).toHaveBeenCalledWith({
      message: 'Message deleted',
      type: 'info',
      duration: 3000,
    });
    expect(pickerOpen(root)).toBe(false);
  });

  it('alerts when the delete fails and shows no confirmation', async () => {
    mockThunks['dm/delete'] = () => Promise.reject(new Error('nope'));
    const root = await open('mine');
    await pressAsync(root, 'chat-message-option-delete');
    await act(async () => {
      await alertButton(0, 'Delete').onPress();
    });

    expect(alertCalls()[1]).toEqual([
      'Error',
      'Failed to delete message. Please try again.',
    ]);
    expect(showMessage).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error deleting message',
      expect.any(Error),
    );
  });
});

describe('reporting', () => {
  it('starts with the report modal hidden and empty', async () => {
    await render();

    expect(mockChildProps.ReportContentModal).toEqual(
      expect.objectContaining({
        visible: false,
        contentType: 'message',
        contentId: '',
        contentSnapshot: '',
        reportedUserId: '',
        reportedUserName: '',
        groupId: '',
      }),
    );
  });

  it("opens the report modal for the other person's message and closes the menu", async () => {
    const root = await open('theirs');
    await pressAsync(root, 'chat-message-option-report');

    expect(mockChildProps.ReportContentModal).toEqual(
      expect.objectContaining({
        visible: true,
        contentType: 'message',
        contentId: 'theirs',
        contentSnapshot: 'fixture text theirs',
        reportedUserId: THEIRS.senderId,
        reportedUserName: THEIRS.senderName,
        groupId: '',
      }),
    );
    expect(pickerOpen(root)).toBe(false);
  });

  it('reports empty text for a message without text', async () => {
    const root = await render();
    setMessagesInStore([msg('img', {text: undefined})]);
    longPress(root, 'img');
    await pressAsync(root, 'chat-message-option-report');

    expect(mockChildProps.ReportContentModal.contentSnapshot).toBe('');
  });

  it('closing the modal hides it and clears the reported message', async () => {
    const root = await open('theirs');
    await pressAsync(root, 'chat-message-option-report');
    act(() => mockChildProps.ReportContentModal.onClose());

    expect(mockChildProps.ReportContentModal).toEqual(
      expect.objectContaining({visible: false, contentId: ''}),
    );
  });
});

describe('image viewer', () => {
  const IMAGE = 'https://example.test/image.png';
  const withImage = msg('pic', {
    text: undefined,
    attachments: [{type: 'image', url: IMAGE} as any],
  });
  const viewers = (root: ReactTestInstance) =>
    root.findAll(
      n => typeof n.type !== 'string' && n.props.onRequestClose !== undefined,
    );

  it('opens the tapped image full screen and closes it', async () => {
    const root = await render();
    setMessagesInStore([withImage]);
    expect(viewers(root)).toHaveLength(0);

    const thumb = byTestID(root, 'chat-message-pic')[0].findAll(
      n =>
        typeof n.type !== 'string' &&
        typeof n.props.onPress === 'function' &&
        n.findAll(c => c.props.source?.uri === IMAGE).length > 0,
    )[0];
    act(() => thumb.props.onPress());

    expect(viewers(root).length).toBeGreaterThan(0);
    expect(
      viewers(root)[0].findAll(c => c.props.source?.uri === IMAGE).length,
    ).toBeGreaterThan(0);

    act(() => viewers(root)[0].props.onRequestClose());
    expect(viewers(root)).toHaveLength(0);
  });
});
