import {ActivityIndicator} from 'react-native';
import {
  act,
  alertCalls,
  cardOf,
  deferred,
  dispatchedArgs,
  flush,
  forcePress,
  hasText,
  member,
  mockDispatch,
  mockState,
  pressableOf,
  pressText,
  rejectWith,
  render,
  requestSponsorship,
  setUp,
  styleOf,
  textNodes,
  typeMessage,
  userImages,
} from '../../../__tests__/groupSponsorsHarness';
import {ReactTestInstance} from 'react-test-renderer';

setUp();

const TITLE = 'Request Sponsorship';
const PLACEHOLDER = 'Share a bit about yourself and your recovery journey...';

const input = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'TextInput' && n.props.onChangeText)[0];
const sendButton = (root: ReactTestInstance) =>
  pressableOf(textNodes(root, 'Send Request')[0]);

async function openFor(name = 'Test Sponsor a') {
  mockState.members = [member('a'), member('b')];
  const tree = await render();
  const card = cardOf(tree.root, name);
  await pressText(card, 'Request as Sponsor');
  return tree;
}

describe('GroupSponsorsScreen, request form', () => {
  it('is closed until a Request button is pressed', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    expect(hasText(tree.root, TITLE)).toBe(false);
  });

  it('opens on the chosen sponsor with the intro text and an empty message', async () => {
    const tree = await openFor('Test Sponsor b');
    expect(hasText(tree.root, TITLE)).toBe(true);
    const modalImage = userImages(tree.root).find(
      i => styleOf(i).width === 64,
    )!;
    expect(modalImage.props.displayName).toBe('Test Sponsor b');
    expect(textNodes(tree.root, 'Test Sponsor b')).toHaveLength(2);
    expect(
      hasText(
        tree.root,
        "Write a message introducing yourself and explaining why you'd like this person to be your sponsor.",
      ),
    ).toBe(true);
    expect(input(tree.root).props).toMatchObject({
      value: '',
      placeholder: PLACEHOLDER,
      multiline: true,
      numberOfLines: 4,
      textAlignVertical: 'top',
    });
    expect(texts(tree.root).some(t => t.startsWith('from '))).toBe(false);
  });

  it('names no source group in This Group mode, even if the row carries one', async () => {
    mockState.members = [member('a', {_groupName: 'Test Group X'})];
    const tree = await render();
    await pressText(tree.root, 'Request as Sponsor');
    expect(hasText(tree.root, TITLE)).toBe(true);
    expect(hasText(tree.root, 'from Test Group X')).toBe(false);
  });

  it('disables Send while the message is empty or blank', async () => {
    const tree = await openFor();
    expect(sendButton(tree.root).props.disabled).toBe(true);
    expect(styleOf(sendButton(tree.root)).backgroundColor).toBe('#BDBDBD');
    await typeMessage(tree.root, '   ');
    expect(sendButton(tree.root).props.disabled).toBe(true);
    await typeMessage(tree.root, 'Hello');
    expect(sendButton(tree.root).props.disabled).toBe(false);
    expect(styleOf(sendButton(tree.root)).backgroundColor).toBe('#2196F3');
  });

  it('alerts Message Required if Send runs with a blank message', async () => {
    const tree = await openFor();
    await typeMessage(tree.root, '  ');
    await forcePress(textNodes(tree.root, 'Send Request')[0]);
    expect(alertCalls()).toEqual([
      ['Message Required', 'Please include a message with your request.'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(hasText(tree.root, TITLE)).toBe(true);
  });

  it('sends the trimmed message to the route group, addressed to the member doc id', async () => {
    const tree = await openFor('Test Sponsor b');
    await typeMessage(tree.root, '  Test message  ');
    await pressText(tree.root, 'Send Request');
    expect(requestSponsorship).toHaveBeenCalledTimes(1);
    // sponsorId is GroupMember.id, the `{groupId}_{userId}` doc id, not the uid.
    expect(requestSponsorship).toHaveBeenCalledWith({
      groupId: 'g1',
      sponsorId: 'g1_b',
      message: 'Test message',
    });
    expect(dispatchedArgs()).toEqual([
      {
        type: 'sponsorship/request',
        arg: {groupId: 'g1', sponsorId: 'g1_b', message: 'Test message'},
      },
    ]);
  });

  it('closes and confirms by name once the request succeeds', async () => {
    const tree = await openFor('Test Sponsor b');
    await typeMessage(tree.root, 'Hi');
    await pressText(tree.root, 'Send Request');
    expect(hasText(tree.root, TITLE)).toBe(false);
    expect(alertCalls()).toEqual([
      [
        'Request Sent',
        'Your sponsorship request has been sent to Test Sponsor b. They will be notified and can accept or decline your request.',
      ],
    ]);
  });

  it('shows a spinner and locks both buttons while sending', async () => {
    const pending = deferred<void>();
    mockDispatch.mockReturnValue({unwrap: () => pending.promise});
    const tree = await openFor();
    await typeMessage(tree.root, 'Hi');
    // Start the send without awaiting it: it stays in flight.
    await act(async () => {
      sendButton(tree.root).props.onPress();
      await flush();
    });
    expect(textNodes(tree.root, 'Send Request')).toHaveLength(0);
    const [spinner] = tree.root.findAllByType(ActivityIndicator);
    expect(spinner.props).toMatchObject({size: 'small', color: '#FFFFFF'});
    expect(pressableOf(spinner).props.disabled).toBe(true);
    expect(pressableOf(textNodes(tree.root, 'Cancel')[0]).props.disabled).toBe(
      true,
    );
    await act(async () => {
      pending.resolve();
      await flush();
    });
    expect(hasText(tree.root, TITLE)).toBe(false);
  });

  it.each([
    ['a rejected string', 'Test reject reason', 'Test reject reason'],
    ['an Error', new Error('Test error message'), 'Test error message'],
    [
      'an error without a message',
      {},
      'Failed to send sponsorship request. Please try again.',
    ],
    // A rejected string is shown as is, even when empty.
    ['an empty string', '', ''],
  ])(
    'alerts Request Failed for %s and keeps the form open',
    async (_label, error, shown) => {
      mockDispatch.mockReturnValue(rejectWith(error));
      const tree = await openFor();
      await typeMessage(tree.root, 'Hi');
      await pressText(tree.root, 'Send Request');
      expect(alertCalls()).toEqual([['Request Failed', shown]]);
      expect(hasText(tree.root, TITLE)).toBe(true);
      expect(input(tree.root).props.value).toBe('Hi');
      expect(sendButton(tree.root).props.disabled).toBe(false);
    },
  );

  it('Cancel closes the form without sending', async () => {
    const tree = await openFor();
    await typeMessage(tree.root, 'Hi');
    await pressText(tree.root, 'Cancel');
    expect(hasText(tree.root, TITLE)).toBe(false);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('the hardware back request closes the form', async () => {
    const tree = await openFor();
    const [modal] = tree.root.findAll(
      n => n.props.onRequestClose && n.props.animationType === 'slide',
    );
    expect(modal.props.transparent).toBe(true);
    await act(async () => {
      modal.props.onRequestClose();
      await flush();
    });
    expect(hasText(tree.root, TITLE)).toBe(false);
  });

  it('clears the message each time the form opens', async () => {
    const tree = await openFor('Test Sponsor a');
    await typeMessage(tree.root, 'Draft');
    await pressText(tree.root, 'Cancel');
    await pressText(cardOf(tree.root, 'Test Sponsor b'), 'Request as Sponsor');
    expect(input(tree.root).props.value).toBe('');
  });

  it('can send a second request after the first one', async () => {
    const tree = await openFor('Test Sponsor a');
    await typeMessage(tree.root, 'First');
    await pressText(tree.root, 'Send Request');
    await pressText(cardOf(tree.root, 'Test Sponsor b'), 'Request as Sponsor');
    await typeMessage(tree.root, 'Second');
    await pressText(tree.root, 'Send Request');
    expect(dispatchedArgs().map(a => a.arg)).toEqual([
      {groupId: 'g1', sponsorId: 'g1_a', message: 'First'},
      {groupId: 'g1', sponsorId: 'g1_b', message: 'Second'},
    ]);
  });
});

function texts(root: ReactTestInstance) {
  return root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''));
}
