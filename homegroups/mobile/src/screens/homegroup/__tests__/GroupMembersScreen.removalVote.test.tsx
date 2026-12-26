/**
 * GroupMembersScreen: the Request Removal dialog, its validation, the
 * initiateAdminRemoval call and what happens after it succeeds or fails.
 */
import {
  act,
  alertSpy,
  dispatchedTypes,
  initiateAdminRemoval,
  member,
  mockNavigate,
  mockState,
  mockUnwrap,
  render,
  setUp,
} from '../../../__tests__/groupMembersHarness';
import {
  flush,
  hasText,
  press,
  pressText,
  reasonInput,
  removalModal,
  startVoteButton,
  typeReason,
} from '../../../__tests__/groupMembersQueries';

setUp();

const FETCHES = ['members/fetch', 'positions/fetch'];

beforeEach(() => {
  mockState.members = [member('a', {isAdmin: true, name: 'Admin Alpha'})];
});

async function openFor(name?: string) {
  if (name !== undefined) {
    mockState.members = [member('a', {isAdmin: true, name})];
  }
  const tree = await render();
  await pressText(tree.root, 'Request Removal');
  return tree;
}

describe('opening the dialog', () => {
  it('is mounted hidden until Request Removal is pressed', async () => {
    const tree = await render();
    expect(removalModal(tree.root).props.visible).toBe(false);

    await pressText(tree.root, 'Request Removal');
    const modal = removalModal(tree.root);
    expect(modal.props.visible).toBe(true);
    expect(modal.props.transparent).toBe(true);
  });

  it('names the admin and explains the vote', async () => {
    const tree = await openFor();

    expect(hasText(tree.root, 'Request Removal: Admin Alpha')).toBe(true);
    expect(
      hasText(
        tree.root,
        'A 7-day vote requiring 2/3 majority will be opened for the group.',
      ),
    ).toBe(true);
  });

  it('falls back to "Admin" for an unnamed admin', async () => {
    const tree = await openFor('');

    expect(hasText(tree.root, 'Request Removal: Admin')).toBe(true);
  });

  it('starts with an empty, multiline, 300-character reason', async () => {
    const tree = await openFor();
    const input = reasonInput(tree.root);

    expect(input.props.value).toBe('');
    expect(input.props.multiline).toBe(true);
    expect(input.props.maxLength).toBe(300);
  });

  it.each([
    [0, undefined],
    [34, 58],
  ])('pads the sheet for a %i bottom inset', async (bottom, padding) => {
    mockState.insetsBottom = bottom;
    const tree = await openFor();
    const sheet = tree.root.findAll(
      n =>
        n.type === 'View' &&
        [n.props.style].flat().some(s => s?.borderTopLeftRadius === 16),
    )[0];
    const flat = Object.assign({}, ...[sheet.props.style].flat());

    expect(flat.padding).toBe(24);
    expect(flat.paddingBottom).toBe(padding);
  });
});

describe('the Start Vote button', () => {
  it.each(['', '   ', '\n'])('is disabled for a %p reason', async reason => {
    const tree = await openFor();
    await typeReason(tree.root, reason);
    const button = startVoteButton(tree.root);

    expect(button.props.disabled).toBe(true);
    expect([button.props.style].flat()).toContainEqual({opacity: 0.5});
  });

  it('is enabled once the reason has text', async () => {
    const tree = await openFor();
    await typeReason(tree.root, 'x');
    const button = startVoteButton(tree.root);

    expect(button.props.disabled).toBe(false);
    expect([button.props.style].flat()).not.toContainEqual({opacity: 0.5});
  });

  it('does nothing for a blank reason even if its handler runs', async () => {
    const tree = await openFor();
    await typeReason(tree.root, '   ');
    await act(async () => {
      await startVoteButton(tree.root).props.onPress();
    });

    expect(dispatchedTypes()).toEqual(FETCHES);
  });
});

describe('starting the vote', () => {
  it('sends the group, the admin user id and name, and the trimmed reason', async () => {
    const tree = await openFor();
    await typeReason(tree.root, '  Test reason  ');
    await press(startVoteButton(tree.root));

    expect(initiateAdminRemoval).toHaveBeenCalledWith({
      groupId: 'g1',
      targetAdminId: 'u-a',
      targetAdminName: 'Admin Alpha',
      reason: 'Test reason',
    });
    expect(dispatchedTypes()).toEqual([...FETCHES, 'adminRemoval/initiate']);
  });

  it('sends "Admin" as the name for an unnamed admin', async () => {
    const tree = await openFor('');
    await typeReason(tree.root, 'Test reason');
    await press(startVoteButton(tree.root));

    expect(initiateAdminRemoval).toHaveBeenCalledWith(
      expect.objectContaining({targetAdminName: 'Admin'}),
    );
  });

  it('shows Initiating... and disables the button while pending', async () => {
    let finish!: () => void;
    mockUnwrap['adminRemoval/initiate'] = () =>
      new Promise<void>(res => (finish = res));
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await act(async () => {
      startVoteButton(tree.root).props.onPress();
      await flush();
    });

    expect(hasText(tree.root, 'Initiating...')).toBe(true);
    expect(startVoteButton(tree.root).props.disabled).toBe(true);

    await act(async () => {
      finish();
      await flush();
    });
  });

  it('on success closes, alerts, and opens the votes list', async () => {
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await press(startVoteButton(tree.root));

    expect(removalModal(tree.root).props.visible).toBe(false);
    expect(alertSpy).toHaveBeenCalledWith(
      'Vote Initiated',
      'The group has been notified. The vote will close in 7 days.',
    );
    expect(mockNavigate).toHaveBeenCalledWith('AdminRemovalRequests', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
  });

  it('on success clears the reason for the next request', async () => {
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await press(startVoteButton(tree.root));
    await pressText(tree.root, 'Request Removal');

    expect(reasonInput(tree.root).props.value).toBe('');
    expect(hasText(tree.root, 'Start Vote')).toBe(true);
  });

  it.each([
    ['the rejection message', 'Not allowed', 'Not allowed'],
    [
      'a fallback for an empty rejection',
      undefined,
      'Failed to initiate removal vote.',
    ],
    [
      'a fallback for an empty-string rejection',
      '',
      'Failed to initiate removal vote.',
    ],
  ])('on failure alerts %s', async (_label, reason, message) => {
    mockUnwrap['adminRemoval/initiate'] = () => Promise.reject(reason);
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await press(startVoteButton(tree.root));

    expect(alertSpy).toHaveBeenCalledWith('Error', message);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('on failure stays open with the reason and re-enables the button', async () => {
    mockUnwrap['adminRemoval/initiate'] = () => Promise.reject('Not allowed');
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await press(startVoteButton(tree.root));

    expect(removalModal(tree.root).props.visible).toBe(true);
    expect(reasonInput(tree.root).props.value).toBe('Test reason');
    expect(hasText(tree.root, 'Start Vote')).toBe(true);
    expect(startVoteButton(tree.root).props.disabled).toBe(false);
  });
});

describe('closing without a vote', () => {
  it('Cancel closes and clears the reason', async () => {
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await pressText(tree.root, 'Cancel');

    expect(removalModal(tree.root).props.visible).toBe(false);
    await pressText(tree.root, 'Request Removal');
    expect(reasonInput(tree.root).props.value).toBe('');
    expect(dispatchedTypes()).toEqual(FETCHES);
  });

  it('the back gesture closes and clears the reason', async () => {
    const tree = await openFor();
    await typeReason(tree.root, 'Test reason');
    await act(async () => {
      removalModal(tree.root).props.onRequestClose();
    });

    expect(removalModal(tree.root).props.visible).toBe(false);
    await pressText(tree.root, 'Request Removal');
    expect(reasonInput(tree.root).props.value).toBe('');
  });

  it('reopening for another admin names that admin', async () => {
    mockState.members = [
      member('a', {isAdmin: true, name: 'Admin Alpha'}),
      member('b', {isAdmin: true, name: 'Admin Bravo'}),
    ];
    const tree = await render();
    const buttons = () =>
      tree.root.findAll(
        n => n.type === 'Text' && n.props.children === 'Request Removal',
      );
    await press(buttons()[0]);
    await pressText(tree.root, 'Cancel');
    await press(buttons()[1]);

    expect(hasText(tree.root, 'Request Removal: Admin Bravo')).toBe(true);
  });
});
