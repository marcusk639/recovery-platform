/**
 * EditMeetingMinutesScreen: what happens after Save Draft is pressed. The
 * success and error alerts, navigation afterwards, the saving state, and the
 * absence of a client-side role gate or unsaved-change guard (the callable
 * decides who may save; leaving the screen discards edits).
 */
import {
  GROUP_ID,
  GROUP_NAME,
  MEETING_DATE,
  MEETING_ID,
  alertCalls,
  failNext,
  holdCalls,
  mockAddListener,
  mockNavigate,
  pressAlertButton,
  render,
  savedPayloads,
  setCurrentUser,
  setUp,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  byID,
  input,
  isSpinning,
  pressAndLeave,
  pressID,
  texts,
  type,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

const save = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'save-minutes-button');

describe('after saving', () => {
  it('confirms the draft and opens the minutes on OK', async () => {
    const tree = await render();
    await save(tree.root);
    expect(alertCalls()).toHaveLength(1);
    const [title, message, buttons] = alertCalls()[0];
    expect(title).toBe('Draft Saved');
    expect(message).toBe('Meeting minutes saved as draft.');
    expect(buttons.map((b: {text: string}) => b.text)).toEqual(['OK']);
    expect(mockNavigate).not.toHaveBeenCalled();

    await pressAlertButton('OK');
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('MeetingMinutes', {
      groupId: GROUP_ID,
      groupName: GROUP_NAME,
      businessMeetingId: MEETING_ID,
      meetingDate: MEETING_DATE,
    });
  });

  it('shows the callable error message and stays put', async () => {
    failNext(
      'call',
      new Error('Only secretaries and admins can record minutes.'),
    );
    const tree = await render();
    await save(tree.root);
    expect(alertCalls()).toEqual([
      ['Error', 'Only secretaries and admins can record minutes.'],
    ]);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(byID(tree.root, 'save-minutes-button').props.disabled).toBe(false);
    expect(texts(tree.root)).toContain('Save Draft');
  });

  it('falls back to a generic message when the error has none', async () => {
    failNext('call', new Error(''));
    const tree = await render();
    await save(tree.root);
    expect(alertCalls()).toEqual([['Error', 'Failed to save minutes.']]);
  });

  it('can save again after a failure', async () => {
    failNext('call', new Error('nope'));
    const tree = await render();
    await save(tree.root);
    await save(tree.root);
    expect(savedPayloads()).toHaveLength(2);
    expect(alertCalls()[1][0]).toBe('Draft Saved');
  });
});

describe('saving state', () => {
  it('disables the button and shows a spinner until the call settles', async () => {
    const tree = await render();
    const release = holdCalls();
    await pressAndLeave(byID(tree.root, 'save-minutes-button'));

    const button = byID(tree.root, 'save-minutes-button');
    expect(button.props.disabled).toBe(true);
    expect(isSpinning(tree.root)).toBe(true);
    expect(texts(tree.root)).not.toContain('Save Draft');
    expect(alertCalls()).toHaveLength(0);

    await release();
    expect(byID(tree.root, 'save-minutes-button').props.disabled).toBe(false);
    expect(isSpinning(tree.root)).toBe(false);
    expect(texts(tree.root)).toContain('Save Draft');
    expect(alertCalls()[0][0]).toBe('Draft Saved');
  });
});

describe('access and leaving', () => {
  it('lets anyone who reaches the screen save, even signed out', async () => {
    setCurrentUser(null);
    const tree = await render();
    await save(tree.root);
    expect(savedPayloads()).toHaveLength(1);
  });

  it('registers no unsaved-change guard', async () => {
    const tree = await render();
    await type(input(tree.root, 'Chair name'), 'Test Chair A');
    expect(mockAddListener).not.toHaveBeenCalled();
  });
});
