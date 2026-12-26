/**
 * TreasurerHandoffScreen recipient view: the card shown to the member a
 * handoff is addressed to, and accepting or declining it.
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
  mockNavigate,
  mockRawCalls,
  mockRouteParams,
  pressText,
  pressableOf,
  releaseCalls,
  render,
  seedDoc,
  setUp,
  spinners,
  textNode,
  texts,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const toMe = (fields: Record<string, unknown> = {}, groupId = 'g1') =>
  seedDoc(`groups/${groupId}`, {
    pendingTreasurerHandoff: handoff({toUserId: 'user1', ...fields}),
  });

describe('card', () => {
  it('names the outgoing treasurer and lists the responsibilities', async () => {
    toMe();
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Treasurer Role Transfer',
      'Fake Outgoing wants to transfer the treasurer role to you.',
      'Treasurer Responsibilities:',
      '• Manage group income and expenses',
      '• Record all financial transactions',
      '• Generate financial reports for business meetings',
      '• Maintain the prudent reserve',
      'Decline',
      'Accept Role',
    ]);
    expect(icons(tree.root).map(i => i.name)).toEqual([
      'account-switch',
      'close',
      'check',
    ]);
  });

  it('shows the handoff message in a message box when there is one', async () => {
    toMe({message: 'Fake: the cash box is in the cupboard'});
    const tree = await render();

    expect(texts(tree.root)).toContain('Fake: the cash box is in the cupboard');
    expect(icons(tree.root).filter(i => i.name === 'message-text')).toEqual([
      expect.objectContaining({size: 20, color: '#757575'}),
    ]);
  });

  it('shows no message box without a message', async () => {
    toMe();
    const tree = await render();
    expect(icons(tree.root).some(i => i.name === 'message-text')).toBe(false);
  });
});

describe('accepting', () => {
  it('confirms with Cancel and Accept before calling anything', async () => {
    toMe();
    const tree = await render();

    await pressText(tree, 'Accept Role');

    const [title, body, buttons] = lastAlert();
    expect(title).toBe('Accept Treasurer Role');
    expect(body).toBe(
      "By accepting, you will become the treasurer for this group. This responsibility includes managing the group's finances.",
    );
    expect(buttons!.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Accept', undefined],
    ]);
    expect(buttons![0].onPress).toBeUndefined();
    expect(calls()).toEqual([]);
  });

  it('Accept calls completeTreasurerHandoff with only the groupId', async () => {
    mockRouteParams.groupId = 'g-acc';
    toMe({}, 'g-acc');
    const tree = await render();

    await pressText(tree, 'Accept Role');
    await confirm('Accept');

    expect(calls()).toEqual([
      {op: 'call', path: 'completeTreasurerHandoff', data: {groupId: 'g-acc'}},
    ]);
    expect(mockRawCalls[0].data).toStrictEqual({groupId: 'g-acc'});
  });

  it('on success alerts, and goes back only when OK is pressed', async () => {
    toMe();
    const tree = await render();
    await pressText(tree, 'Accept Role');
    await confirm('Accept');

    const [title, body, buttons] = lastAlert();
    expect([title, body]).toEqual([
      'Success',
      'You are now the treasurer for this group.',
    ]);
    expect(buttons!.map(b => b.text)).toEqual(['OK']);
    expect(mockGoBack).not.toHaveBeenCalled();

    await confirm('OK');

    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('on failure alerts the server message, or the fallback, and stays', async () => {
    toMe();
    const tree = await render();
    const error = new Error('Fake: handoff expired');
    failNext('call', error, 'completeTreasurerHandoff');
    await pressText(tree, 'Accept Role');
    await confirm('Accept');

    expect(lastAlert()).toEqual(['Error', 'Fake: handoff expired']);
    expect(logger.error).toHaveBeenCalledWith('Error accepting handoff', error);

    failNext('call', {}, 'completeTreasurerHandoff');
    await pressText(tree, 'Accept Role');
    await confirm('Accept');

    expect(lastAlert()).toEqual(['Error', 'Failed to accept transfer.']);
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(texts(tree.root)).toContain('Accept Role');
  });
});

describe('declining', () => {
  it('confirms with Cancel and a destructive Decline', async () => {
    toMe();
    const tree = await render();

    await pressText(tree, 'Decline');

    const [title, body, buttons] = lastAlert();
    expect([title, body]).toEqual([
      'Decline Transfer',
      'Are you sure you want to decline the treasurer role?',
    ]);
    expect(buttons!.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Decline', 'destructive'],
    ]);
    expect(calls()).toEqual([]);
  });

  it('Decline calls cancelTreasurerHandoff with only the groupId and alerts', async () => {
    toMe();
    const tree = await render();

    await pressText(tree, 'Decline');
    await confirm('Decline');

    expect(calls()).toEqual([
      {op: 'call', path: 'cancelTreasurerHandoff', data: {groupId: 'g1'}},
    ]);
    expect(mockRawCalls[0].data).toStrictEqual({groupId: 'g1'});
    expect(lastAlert()).toEqual([
      'Declined',
      'You have declined the treasurer role.',
    ]);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('on failure alerts the server message, or the fallback', async () => {
    toMe();
    const tree = await render();
    const error = new Error('Fake: decline refused');
    failNext('call', error, 'cancelTreasurerHandoff');
    await pressText(tree, 'Decline');
    await confirm('Decline');

    expect(lastAlert()).toEqual(['Error', 'Fake: decline refused']);
    expect(logger.error).toHaveBeenCalledWith('Error declining handoff', error);

    failNext('call', new Error(''), 'cancelTreasurerHandoff');
    await pressText(tree, 'Decline');
    await confirm('Decline');

    expect(lastAlert()).toEqual(['Error', 'Failed to decline transfer.']);
  });
});

describe('submitting state', () => {
  it('disables both buttons and shows a spinner in each while a call runs', async () => {
    toMe();
    const tree = await render();
    holdCalls();
    await pressText(tree, 'Accept Role');
    await confirm('Accept');

    expect(texts(tree.root)).not.toContain('Accept Role');
    expect(texts(tree.root)).not.toContain('Decline');
    expect(spinners(tree.root)).toEqual([
      expect.objectContaining({size: 'small', color: '#C62828'}),
      expect.objectContaining({size: 'small', color: '#FFFFFF'}),
    ]);
    const nodes = tree.root.findAll(n => n.type === 'ActivityIndicator');
    expect(nodes.map(n => pressableOf(n).props.disabled)).toEqual([
      true,
      true,
    ]);

    await releaseCalls();

    expect(spinners(tree.root)).toEqual([]);
    expect(pressableOf(textNode(tree.root, 'Decline')).props.disabled).toBe(
      false,
    );
  });

  it('re-enables after a failed decline', async () => {
    toMe();
    const tree = await render();
    failNext('call', new Error('fake'), 'cancelTreasurerHandoff');
    await pressText(tree, 'Decline');
    await confirm('Decline');

    expect(
      pressableOf(textNode(tree.root, 'Accept Role')).props.disabled,
    ).toBe(false);
  });
});
