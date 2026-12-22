import {Modal, TouchableOpacity} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  ADMIN_GROUP,
  MEMBER_GROUP,
  act,
  alertMock,
  fetchAnnouncementsForGroup,
  has,
  inputWithPlaceholder,
  mockCallable,
  mockHttpsCallable,
  mockNavigate,
  mockTrial,
  pressID,
  pressText,
  pressableWithText,
  render,
  renderTree,
  rerender,
  mockState,
  resetState,
  setUp,
  texts,
  type,
} from './groupAnnouncementsHarness';

// Characterization tests: pin posting one announcement to several of the
// admin's groups before the screen is split.
setUp();

const BUTTON = 'group-announcements-multi-group-button';
const OTHER = {id: 'g2', name: 'Other Group', admins: ['user1']};
const THIRD = {id: 'g3', name: 'Third Group', admins: ['user1']};

async function openMulti() {
  mockState.adminGroups = [ADMIN_GROUP, OTHER, undefined, THIRD];
  const root = await render();
  await pressID(root, BUTTON);
  return root;
}
function fill(root: ReactTestInstance, title: string, content: string) {
  type(inputWithPlaceholder(root, 'Enter announcement title'), title);
  type(inputWithPlaceholder(root, 'Enter announcement details...'), content);
}
const submitButton = (root: ReactTestInstance, groups: number) =>
  pressableWithText(root, `Post to ${groups} Group${groups === 1 ? '' : 's'}`);

describe('GroupAnnouncementsScreen — multi-group button', () => {
  it('is hidden when the admin runs no other group', async () => {
    resetState({adminGroups: [ADMIN_GROUP, undefined]});
    expect(has(await render(), BUTTON)).toBe(false);
  });

  it('is hidden from a member even when they admin other groups', async () => {
    resetState({group: MEMBER_GROUP, adminGroups: [OTHER]});
    expect(has(await render(), BUTTON)).toBe(false);
  });

  it('shows for an admin of another group', async () => {
    resetState({adminGroups: [ADMIN_GROUP, OTHER]});
    const root = await render();
    expect(texts(root)).toContain('Post to multiple groups');
  });

  it('sends an admin with no subscription to the upgrade screen', async () => {
    resetState({adminGroups: [ADMIN_GROUP, OTHER]});
    Object.assign(mockTrial, {isActive: false, isExpired: true});
    const root = await render();
    await pressID(root, BUTTON);
    expect(mockNavigate).toHaveBeenCalledWith('SubscriptionUpgrade', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
    expect(texts(root)).not.toContain('Post to Multiple Groups');
  });
});

describe('GroupAnnouncementsScreen — multi-group modal', () => {
  it('lists the current group, fixed, and the other admin groups', async () => {
    const root = await openMulti();
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Post to Multiple Groups',
        'Test Group',
        'Current group',
        'Other Group',
        'Third Group',
      ]),
    );
    const currentRow = root
      .findAllByType(TouchableOpacity)
      .find(n => texts(n).includes('Current group'));
    expect(currentRow!.props.disabled).toBe(true);
    expect(currentRow!.props.onPress).toBeUndefined();
  });

  it('labels the current group generically once it leaves the store', async () => {
    resetState({adminGroups: [OTHER]});
    const tree = await renderTree();
    mockState.group = undefined;
    await rerender(tree);
    await pressID(tree.root, BUTTON);
    expect(texts(tree.root)).toContain('Current Group');
  });

  it('keeps submit disabled until title and content are filled', async () => {
    const root = await openMulti();
    expect(submitButton(root, 1).props.disabled).toBe(true);
    fill(root, 'Title', '  ');
    expect(submitButton(root, 1).props.disabled).toBe(true);
    fill(root, 'Title', 'Body');
    expect(submitButton(root, 1).props.disabled).toBe(false);
  });

  it('counts the groups as they are ticked and unticked', async () => {
    const root = await openMulti();
    await pressText(root, 'Other Group');
    await pressText(root, 'Third Group');
    expect(texts(root)).toContain('Post to 3 Groups');
    await pressText(root, 'Other Group');
    expect(texts(root)).toContain('Post to 2 Groups');
  });

  it('posts the trimmed text to the ticked groups and refreshes', async () => {
    const root = await openMulti();
    await pressText(root, 'Third Group');
    fill(root, ' Title ', ' Body ');
    (fetchAnnouncementsForGroup as jest.Mock).mockClear();
    await act(async () => submitButton(root, 2).props.onPress());
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      'createMultiGroupAnnouncement',
    );
    expect(mockCallable).toHaveBeenCalledWith({
      groupIds: ['g1', 'g3'],
      title: 'Title',
      content: 'Body',
    });
    expect(alertMock()).toHaveBeenCalledWith(
      'Posted!',
      'Announcement posted to 2 groups.',
    );
    expect(fetchAnnouncementsForGroup).toHaveBeenCalledWith({
      groupId: 'g1',
      isAdmin: true,
    });
    expect(texts(root)).not.toContain('Post to Multiple Groups');
  });

  it('says group, singular, when one group received it', async () => {
    mockCallable.mockResolvedValue({data: {createdCount: 1}});
    const root = await openMulti();
    fill(root, 'Title', 'Body');
    await act(async () => submitButton(root, 1).props.onPress());
    expect(alertMock()).toHaveBeenCalledWith(
      'Posted!',
      'Announcement posted to 1 group.',
    );
  });

  it('clears the form and selection after posting', async () => {
    const root = await openMulti();
    await pressText(root, 'Other Group');
    fill(root, 'Title', 'Body');
    await act(async () => submitButton(root, 2).props.onPress());
    await pressID(root, BUTTON);
    expect(
      inputWithPlaceholder(root, 'Enter announcement title').props.value,
    ).toBe('');
    expect(texts(root)).toContain('Post to 1 Group');
  });

  it("shows the server's message when posting fails", async () => {
    mockCallable.mockRejectedValue(new Error('Not an admin of g2'));
    const root = await openMulti();
    fill(root, 'Title', 'Body');
    await act(async () => submitButton(root, 1).props.onPress());
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Not an admin of g2');
    expect(texts(root)).toContain('Post to Multiple Groups');
  });

  it('falls back to a generic message when the error has none', async () => {
    mockCallable.mockRejectedValue({});
    const root = await openMulti();
    fill(root, 'Title', 'Body');
    await act(async () => submitButton(root, 1).props.onPress());
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to post announcement. Please try again.',
    );
  });

  it.each([['✕'], ['back']])(
    'keeps the text but resets the selection when closed with %s',
    async how => {
      const root = await openMulti();
      await pressText(root, 'Other Group');
      fill(root, 'Title', 'Body');
      if (how === 'back') {
        const open = root.findAllByType(Modal).find(m => m.props.visible);
        act(() => open!.props.onRequestClose());
      } else {
        await pressText(root, '✕');
      }
      expect(texts(root)).not.toContain('Post to Multiple Groups');
      await pressID(root, BUTTON);
      expect(
        inputWithPlaceholder(root, 'Enter announcement title').props.value,
      ).toBe('Title');
      expect(texts(root)).toContain('Post to 1 Group');
    },
  );
});
