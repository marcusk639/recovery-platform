/**
 * TreasurerHandoffScreen: initiating a handoff from the selection footer.
 * The confirm alert, the exact initiateTreasurerHandoff payload, success and
 * failure handling, and the submitting state.
 */
import renderer from 'react-test-renderer';
import {
  alertCalls,
  calls,
  confirm,
  failNext,
  holdCalls,
  icons,
  lastAlert,
  logger,
  messageInput,
  mockGoBack,
  mockNavigate,
  mockRawCalls,
  mockRouteParams,
  pressText,
  pressableOf,
  releaseCalls,
  render,
  searchInput,
  seedDoc,
  setUp,
  spinners,
  textNode,
  texts,
  type,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const footer = (tree: renderer.ReactTestRenderer) =>
  texts(tree.root).filter(t => t.startsWith('Transfer to: '));

async function chooseAndStart(name: string, note?: string) {
  const tree = await render();
  await pressText(tree, name);
  if (note !== undefined) {
    await type(messageInput(tree.root), note);
  }
  await pressText(tree, 'Initiate Transfer');
  return tree;
}

describe('confirm alert', () => {
  it('names the chosen member and offers Cancel and Transfer', async () => {
    await chooseAndStart('Alpha');

    const [title, body, buttons] = lastAlert();
    expect(title).toBe('Confirm Transfer');
    expect(body).toBe(
      'Are you sure you want to transfer the treasurer role to Alpha? They will need to accept the transfer.',
    );
    expect(buttons!.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Transfer', undefined],
    ]);
    expect(buttons![0].onPress).toBeUndefined();
  });

  it('calls nothing until Transfer is pressed', async () => {
    await chooseAndStart('Alpha');
    expect(calls()).toEqual([]);
  });
});

describe('initiateTreasurerHandoff payload', () => {
  it('sends the group, the member userId and the trimmed message', async () => {
    await chooseAndStart('Beta', '  Fake handover note \n');
    await confirm('Transfer');

    expect(calls()).toEqual([
      {
        op: 'call',
        path: 'initiateTreasurerHandoff',
        data: {groupId: 'g1', toUserId: 'u3', message: 'Fake handover note'},
      },
    ]);
  });

  it('sends message undefined when none was typed', async () => {
    await chooseAndStart('Alpha');
    await confirm('Transfer');

    expect(mockRawCalls).toHaveLength(1);
    expect(mockRawCalls[0].name).toBe('initiateTreasurerHandoff');
    expect(mockRawCalls[0].data).toStrictEqual({
      groupId: 'g1',
      toUserId: 'u2',
      message: undefined,
    });
  });

  it('sends message undefined for a whitespace-only message', async () => {
    await chooseAndStart('Alpha', '   \n ');
    await confirm('Transfer');

    expect(mockRawCalls[0].data).toStrictEqual({
      groupId: 'g1',
      toUserId: 'u2',
      message: undefined,
    });
  });

  it('keeps inner whitespace and punctuation of the message as typed', async () => {
    await chooseAndStart('Alpha', ' a  b, 0.00 ');
    await confirm('Transfer');

    expect(mockRawCalls[0].data.message).toBe('a  b, 0.00');
  });

  it('uses the route groupId', async () => {
    mockRouteParams.groupId = 'g-route';
    seedDoc('members/r1', {groupId: 'g-route', userId: 'u5'});
    seedDoc('users/u5', {displayName: 'Delta'});
    await chooseAndStart('Delta');
    await confirm('Transfer');

    expect(mockRawCalls[0].data).toStrictEqual({
      groupId: 'g-route',
      toUserId: 'u5',
      message: undefined,
    });
  });
});

describe('after the call', () => {
  it('on success alerts, clears the selection and the message, and stays on screen', async () => {
    const tree = await chooseAndStart('Alpha', 'fake');
    await confirm('Transfer');

    expect(lastAlert()).toEqual([
      'Transfer Initiated',
      'A transfer request has been sent to Alpha. They will need to accept it to complete the transfer.',
    ]);
    expect(footer(tree)).toEqual([]);
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();

    await pressText(tree, 'Alpha');
    expect(messageInput(tree.root).props.value).toBe('');
  });

  it('on success keeps the search text', async () => {
    const tree = await render();
    await type(searchInput(tree.root), 'alp');
    await pressText(tree, 'Alpha');
    await pressText(tree, 'Initiate Transfer');
    await confirm('Transfer');

    expect(searchInput(tree.root).props.value).toBe('alp');
  });

  it('on failure alerts the server message and keeps the selection and message', async () => {
    const error = Object.assign(new Error('Fake server says no'), {
      code: 'functions/failed-precondition',
    });
    failNext('call', error, 'initiateTreasurerHandoff');
    const tree = await chooseAndStart('Alpha', 'fake note');
    await confirm('Transfer');

    expect(lastAlert()).toEqual(['Error', 'Fake server says no']);
    expect(logger.error).toHaveBeenCalledWith(
      'Error initiating handoff',
      error,
    );
    expect(footer(tree)).toEqual(['Transfer to: Alpha']);
    expect(messageInput(tree.root).props.value).toBe('fake note');
    expect(texts(tree.root)).toContain('Initiate Transfer');
  });

  it('on failure without a message alerts the fallback text', async () => {
    failNext('call', {}, 'initiateTreasurerHandoff');
    await chooseAndStart('Alpha');
    await confirm('Transfer');

    expect(lastAlert()).toEqual(['Error', 'Failed to initiate transfer.']);
  });

  it('on failure with an empty message alerts the fallback text', async () => {
    failNext('call', new Error(''), 'initiateTreasurerHandoff');
    await chooseAndStart('Alpha');
    await confirm('Transfer');

    expect(lastAlert()).toEqual(['Error', 'Failed to initiate transfer.']);
  });

  it('raises exactly two alerts on success: confirm, then initiated', async () => {
    await chooseAndStart('Alpha');
    await confirm('Transfer');
    expect(alertCalls().map(c => c[0])).toEqual([
      'Confirm Transfer',
      'Transfer Initiated',
    ]);
  });
});

describe('submitting state', () => {
  it('disables the button and swaps its label for a white spinner until the call settles', async () => {
    holdCalls();
    const tree = await chooseAndStart('Alpha');
    await confirm('Transfer');

    expect(texts(tree.root)).not.toContain('Initiate Transfer');
    expect(spinners(tree.root)).toEqual([
      expect.objectContaining({size: 'small', color: '#FFFFFF'}),
    ]);
    expect(icons(tree.root).some(i => i.name === 'send')).toBe(false);
    const spinner = tree.root.findAll(n => n.type === 'ActivityIndicator')[0];
    const button = pressableOf(spinner);
    expect(button.props.disabled).toBe(true);
    expect(Object.assign({}, ...[button.props.style].flat(3))).toMatchObject({
      backgroundColor: '#FFCC80',
    });

    await releaseCalls();
    expect(spinners(tree.root)).toEqual([]);
  });

  it('re-enables the button after a failure', async () => {
    failNext('call', new Error('fake'), 'initiateTreasurerHandoff');
    const tree = await chooseAndStart('Alpha');
    await confirm('Transfer');

    const node = pressableOf(textNode(tree.root, 'Initiate Transfer'));
    expect(node.props.disabled).toBe(false);
    expect(Object.assign({}, ...[node.props.style].flat(3))).toMatchObject({
      backgroundColor: '#FF9800',
    });
  });
});
