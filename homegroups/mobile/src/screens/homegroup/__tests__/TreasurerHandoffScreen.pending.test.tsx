/**
 * TreasurerHandoffScreen: the initiator's waiting view, cancelling a pending
 * handoff, and switching views as the group document changes live.
 */
import {
  calls,
  confirm,
  failNext,
  handoff,
  holdCalls,
  icons,
  lastAlert,
  logger,
  mockGoBack,
  mockListeners,
  mockRawCalls,
  pressText,
  pressableOf,
  pushGroup,
  releaseCalls,
  render,
  seedDoc,
  setUp,
  spinners,
  textNode,
  texts,
  type,
  messageInput,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const fromMe = (fields: Record<string, unknown> = {}) =>
  seedDoc('groups/g1', {
    pendingTreasurerHandoff: handoff({fromUserId: 'user1', ...fields}),
  });

describe('waiting view', () => {
  it('names the recipient and shows an orange awaiting spinner', async () => {
    fromMe({toUserName: 'Fake Next'});
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Transfer Pending',
      'Waiting for Fake Next to accept the treasurer role.',
      'Awaiting response...',
      'Cancel Transfer',
    ]);
    expect(icons(tree.root)).toEqual([
      expect.objectContaining({name: 'clock-outline', size: 64}),
    ]);
    expect(spinners(tree.root)).toEqual([
      expect.objectContaining({size: 'small', color: '#FF9800'}),
    ]);
  });

  it('does not show the handoff message to the initiator', async () => {
    fromMe({message: 'Fake private note'});
    const tree = await render();
    expect(texts(tree.root)).not.toContain('Fake private note');
  });
});

describe('cancelling', () => {
  it('confirms with No and a destructive Yes, Cancel before calling anything', async () => {
    fromMe();
    const tree = await render();

    await pressText(tree, 'Cancel Transfer');

    const [title, body, buttons] = lastAlert();
    expect([title, body]).toEqual([
      'Cancel Transfer',
      'Are you sure you want to cancel the transfer request?',
    ]);
    expect(buttons!.map(b => [b.text, b.style])).toEqual([
      ['No', 'cancel'],
      ['Yes, Cancel', 'destructive'],
    ]);
    expect(buttons![0].onPress).toBeUndefined();
    expect(calls()).toEqual([]);
  });

  it('Yes, Cancel calls cancelTreasurerHandoff with only the groupId and alerts', async () => {
    fromMe();
    const tree = await render();

    await pressText(tree, 'Cancel Transfer');
    await confirm('Yes, Cancel');

    expect(calls()).toEqual([
      {op: 'call', path: 'cancelTreasurerHandoff', data: {groupId: 'g1'}},
    ]);
    expect(mockRawCalls[0].data).toStrictEqual({groupId: 'g1'});
    expect(lastAlert()).toEqual([
      'Cancelled',
      'Transfer request has been cancelled.',
    ]);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('on failure alerts the server message, or the fallback', async () => {
    fromMe();
    const tree = await render();
    const error = new Error('Fake: already accepted');
    failNext('call', error, 'cancelTreasurerHandoff');
    await pressText(tree, 'Cancel Transfer');
    await confirm('Yes, Cancel');

    expect(lastAlert()).toEqual(['Error', 'Fake: already accepted']);
    expect(logger.error).toHaveBeenCalledWith('Error cancelling handoff', error);

    failNext('call', {}, 'cancelTreasurerHandoff');
    await pressText(tree, 'Cancel Transfer');
    await confirm('Yes, Cancel');

    expect(lastAlert()).toEqual(['Error', 'Failed to cancel transfer.']);
  });

  it('swaps the label for a red spinner and disables the button while the call runs', async () => {
    fromMe();
    const tree = await render();
    holdCalls();
    await pressText(tree, 'Cancel Transfer');
    await confirm('Yes, Cancel');

    expect(texts(tree.root)).not.toContain('Cancel Transfer');
    expect(spinners(tree.root)).toEqual([
      expect.objectContaining({color: '#FF9800'}),
      expect.objectContaining({size: 'small', color: '#C62828'}),
    ]);
    const nodes = tree.root.findAll(n => n.type === 'ActivityIndicator');
    expect(pressableOf(nodes[1]).props.disabled).toBe(true);

    await releaseCalls();

    expect(
      pressableOf(textNode(tree.root, 'Cancel Transfer')).props.disabled,
    ).toBe(false);
  });
});

describe('live group document', () => {
  it('listens exactly once for the screen lifetime', async () => {
    await render();
    await pushGroup({pendingTreasurerHandoff: handoff({toUserId: 'user1'})});
    await pushGroup({});
    expect(mockListeners.map(l => l.path)).toEqual(['groups/g1']);
  });

  it('moves the initiator to the waiting view when their handoff appears, and back when cleared', async () => {
    const tree = await render();
    await pressText(tree, 'Alpha');

    await pushGroup({pendingTreasurerHandoff: handoff({fromUserId: 'user1'})});
    expect(texts(tree.root)[0]).toBe('Transfer Pending');

    await pushGroup({pendingTreasurerHandoff: null});
    expect(texts(tree.root)[0]).toBe('Transfer Treasurer Role');
  });

  it('keeps an unsent selection and message across a pending round trip', async () => {
    const tree = await render();
    await pressText(tree, 'Alpha');
    await type(messageInput(tree.root), 'fake kept');

    await pushGroup({pendingTreasurerHandoff: handoff({fromUserId: 'user1'})});
    await pushGroup(undefined);

    expect(texts(tree.root)).toContain('Transfer to: Alpha');
    expect(messageInput(tree.root).props.value).toBe('fake kept');
  });

  it('switches a member to the recipient view when a handoff to them arrives', async () => {
    const tree = await render();

    await pushGroup({
      pendingTreasurerHandoff: handoff({
        toUserId: 'user1',
        fromUserName: 'Fake Live',
      }),
    });

    expect(texts(tree.root).slice(0, 2)).toEqual([
      'Treasurer Role Transfer',
      'Fake Live wants to transfer the treasurer role to you.',
    ]);
  });

  it('returns a recipient who is also a treasurer to the selection view once the handoff is gone', async () => {
    seedDoc('groups/g1', {
      pendingTreasurerHandoff: handoff({toUserId: 'user1'}),
    });
    const tree = await render();

    await pushGroup({});

    expect(texts(tree.root)[0]).toBe('Transfer Treasurer Role');
  });
});
