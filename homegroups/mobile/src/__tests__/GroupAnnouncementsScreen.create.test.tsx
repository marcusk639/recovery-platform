import {ActivityIndicator, Modal} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  alertMock,
  byTestID,
  createAnnouncement,
  fails,
  hangs,
  has,
  mockAuth,
  mockNavigate,
  mockResults,
  mockTrial,
  pressID,
  pressText,
  render,
  setUp,
  texts,
  type,
} from './groupAnnouncementsHarness';

// Characterization tests: pin the create-announcement modal, its validation,
// pinning and scheduling before the screen is split.
setUp();

const TITLE = 'announcement-title-input';
const CONTENT = 'announcement-content-input';
const SUBMIT = 'announcement-submit-button';

async function openCreate() {
  const root = await render();
  await pressID(root, 'group-announcements-create-button');
  return root;
}
function fill(root: ReactTestInstance, title: string, content: string) {
  type(byTestID(root, TITLE)[0], title);
  type(byTestID(root, CONTENT)[0], content);
}
const submit = (root: ReactTestInstance) => pressID(root, SUBMIT);
const picker = (root: ReactTestInstance, mode: string) =>
  root.findAll(n => n.type === 'DateTimePicker' && n.props.mode === mode);
const lastCreate = () =>
  (createAnnouncement as jest.Mock).mock.calls.slice(-1)[0][0];

describe('GroupAnnouncementsScreen — create modal', () => {
  it('is closed until the admin presses Create Announcement', async () => {
    const root = await render();
    expect(has(root, TITLE)).toBe(false);
    await pressID(root, 'group-announcements-create-button');
    expect(has(root, TITLE)).toBe(true);
    expect(texts(root)).toContain('Create Announcement');
  });

  it('sends an admin with no subscription to the upgrade screen instead', async () => {
    Object.assign(mockTrial, {isActive: false, isExpired: true});
    const root = await openCreate();
    expect(mockNavigate).toHaveBeenCalledWith('SubscriptionUpgrade', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
    expect(has(root, TITLE)).toBe(false);
  });

  it('limits the title to 100 and the content to 2000 characters', async () => {
    const root = await openCreate();
    expect(byTestID(root, TITLE)[0].props.maxLength).toBe(100);
    expect(byTestID(root, CONTENT)[0].props.maxLength).toBe(2000);
  });

  it.each([
    ['', 'Body'],
    ['Title', '   '],
  ])('rejects a blank title or content (%j, %j)', async (title, content) => {
    const root = await openCreate();
    fill(root, title, content);
    await submit(root);
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Please enter both a title and content.',
    );
    expect(createAnnouncement).not.toHaveBeenCalled();
  });

  it('asks a user who signed out meanwhile to sign in', async () => {
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    mockAuth.currentUser = null;
    await submit(root);
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Please sign in to create an announcement.',
    );
    expect(createAnnouncement).not.toHaveBeenCalled();
  });

  it('posts the trimmed announcement, closes and confirms', async () => {
    const root = await openCreate();
    fill(root, '  Title  ', '  Body  ');
    await submit(root);
    expect(createAnnouncement).toHaveBeenCalledWith({
      groupId: 'g1',
      title: 'Title',
      content: 'Body',
      isPinned: false,
      scheduledFor: undefined,
      userId: 'user1',
      memberId: 'user1',
    });
    expect(has(root, TITLE)).toBe(false);
    expect(alertMock()).toHaveBeenCalledWith(
      'Posted!',
      'Announcement posted successfully',
    );
  });

  it('clears the form after a successful post', async () => {
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    await submit(root);
    await pressID(root, 'group-announcements-create-button');
    expect(byTestID(root, TITLE)[0].props.value).toBe('');
    expect(byTestID(root, CONTENT)[0].props.value).toBe('');
  });

  it('pins the announcement when the box is ticked', async () => {
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    await pressText(root, 'Pin this announcement');
    expect(texts(root)).toContain('✓');
    await submit(root);
    expect(lastCreate().isPinned).toBe(true);
  });

  it('keeps the modal and its text open when posting fails', async () => {
    mockResults['announcements/create'] = fails(new Error('denied'));
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    await submit(root);
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to create announcement. Please try again.',
    );
    expect(byTestID(root, TITLE)[0].props.value).toBe('Title');
  });

  it('shows a spinner and disables submit while posting', async () => {
    mockResults['announcements/create'] = hangs;
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    await submit(root);
    const button = byTestID(root, SUBMIT)[0];
    expect(button.props.disabled).toBe(true);
    expect(button.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it.each([['✕'], ['back']])(
    'discards the form when closed with %s',
    async how => {
      const root = await openCreate();
      fill(root, 'Title', 'Body');
      await pressText(root, 'Pin this announcement');
      if (how === 'back') {
        act(() => root.findAllByType(Modal)[0].props.onRequestClose());
      } else {
        await pressText(root, '✕');
      }
      expect(has(root, TITLE)).toBe(false);
      await pressID(root, 'group-announcements-create-button');
      expect(byTestID(root, TITLE)[0].props.value).toBe('');
      expect(texts(root)).not.toContain('✓');
    },
  );
});

describe('GroupAnnouncementsScreen — scheduling', () => {
  async function openScheduled() {
    const root = await openCreate();
    fill(root, 'Title', 'Body');
    await pressText(root, 'Schedule for later');
    return root;
  }

  it('hides the date and time until scheduling is ticked', async () => {
    const root = await openCreate();
    expect(texts(root)).not.toContain('Date');
    expect(texts(root)).toContain('Post Announcement');
    await pressText(root, 'Schedule for later');
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Date', 'Time', 'Schedule Announcement']),
    );
  });

  it('defaults to about an hour from now', async () => {
    const before = Date.now();
    const root = await openScheduled();
    await submit(root);
    const when = lastCreate().scheduledFor as Date;
    expect(when.getTime()).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
    expect(when.getTime()).toBeLessThan(Date.now() + 61 * 60 * 1000);
    expect(alertMock()).toHaveBeenCalledWith(
      'Scheduled!',
      `Announcement scheduled for ${when.toLocaleString()}`,
    );
  });

  it('opens a date picker that cannot go into the past', async () => {
    const root = await openScheduled();
    expect(picker(root, 'date')).toHaveLength(0);
    await pressText(root, 'Date');
    const [datePicker] = picker(root, 'date');
    expect(datePicker.props.minimumDate.getTime()).toBeLessThanOrEqual(
      Date.now(),
    );
  });

  it('changes the day but keeps the time when a date is picked', async () => {
    const root = await openScheduled();
    await pressText(root, 'Date');
    const before = picker(root, 'date')[0].props.value as Date;
    const picked = new Date(2030, 6, 4, 23, 59);
    act(() => picker(root, 'date')[0].props.onChange({}, picked));
    expect(picker(root, 'date')).toHaveLength(0);
    await submit(root);
    const when = lastCreate().scheduledFor as Date;
    expect([when.getFullYear(), when.getMonth(), when.getDate()]).toEqual([
      2030, 6, 4,
    ]);
    expect([when.getHours(), when.getMinutes()]).toEqual([
      before.getHours(),
      before.getMinutes(),
    ]);
  });

  it('changes the time but keeps the day when a time is picked', async () => {
    const root = await openScheduled();
    await pressText(root, 'Date');
    act(() => picker(root, 'date')[0].props.onChange({}, new Date(2030, 6, 4)));
    await pressText(root, 'Time');
    act(() =>
      picker(root, 'time')[0].props.onChange({}, new Date(2000, 0, 1, 7, 5)),
    );
    expect(picker(root, 'time')).toHaveLength(0);
    const shown = new Date(2030, 6, 4, 7, 5);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        shown.toLocaleDateString(),
        shown.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
      ]),
    );
    await submit(root);
    const when = lastCreate().scheduledFor as Date;
    expect([when.getDate(), when.getHours(), when.getMinutes()]).toEqual([
      4, 7, 5,
    ]);
  });

  it('closes a picker without changes when it is dismissed', async () => {
    const root = await openScheduled();
    await pressText(root, 'Time');
    const before = picker(root, 'time')[0].props.value as Date;
    act(() => picker(root, 'time')[0].props.onChange({}, undefined));
    expect(picker(root, 'time')).toHaveLength(0);
    await submit(root);
    expect(lastCreate().scheduledFor).toEqual(before);
  });

  it('rejects a scheduled time in the past', async () => {
    const root = await openScheduled();
    await pressText(root, 'Date');
    act(() => picker(root, 'date')[0].props.onChange({}, new Date(2020, 0, 1)));
    await submit(root);
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Scheduled time must be in the future',
    );
    expect(createAnnouncement).not.toHaveBeenCalled();
  });

  it('posts immediately again once scheduling is unticked', async () => {
    const root = await openScheduled();
    await pressText(root, 'Schedule for later');
    await submit(root);
    expect(lastCreate().scheduledFor).toBeUndefined();
    expect(alertMock()).toHaveBeenCalledWith(
      'Posted!',
      'Announcement posted successfully',
    );
  });
});
