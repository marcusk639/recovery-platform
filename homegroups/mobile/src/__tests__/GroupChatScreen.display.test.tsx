import {Linking} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  byTestID,
  hasText,
  msg,
  render,
  resetState,
  setUp,
  texts,
} from './groupChatHarness';

// Characterization tests: pin how a message bubble renders (text, mentions,
// links, replies, reactions, attachments) and the full-screen image viewer.
setUp();

beforeEach(() => {
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});

const IMG = 'https://cdn.test/photo.png';

/** Presses the nearest ancestor of `node` that handles onPress. */
function pressAncestor(node: ReactTestInstance) {
  let current: ReactTestInstance | null = node;
  while (current && !current.props.onPress) {
    current = current.parent;
  }
  act(() => {
    current!.props.onPress();
  });
}

const withSource = (root: ReactTestInstance, uri: string) =>
  root.findAll(n => n.props.source?.uri === uri && n.type === 'Image');
const modal = (root: ReactTestInstance) =>
  root.findAll(n => n.props.onRequestClose !== undefined);
const icon = (root: ReactTestInstance, name: string) =>
  root.findAll(n => n.type === ('Icon' as any) && n.props.name === name);
const styleOf = (node: ReactTestInstance) =>
  Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));

async function renderOne(fields: Parameters<typeof msg>[1]) {
  resetState({messages: [msg('m1', fields)]});
  return render();
}

describe('GroupChatScreen — message text', () => {
  it('renders the text inside the testID text node', async () => {
    const root = await renderOne({text: 'plain words'});
    const node = byTestID(root, 'chat-message-text-m1')[0];
    expect(texts(node).join('|')).toContain('plain words');
  });

  // The split regex has nested capture groups, so each mention is followed by
  // its bare name and each link appears twice. Pinned as-is (known bug).
  it('repeats the name after a mention and repeats links', async () => {
    const root = await renderOne({text: 'hi @Bo see https://a.org ok'});
    const parts = byTestID(root, 'chat-message-text-m1')[0]
      .findAll(n => n.type === 'Text')
      .slice(1)
      .map(n => n.props.children);
    expect(parts).toEqual([
      'hi ',
      '@Bo',
      'Bo',
      ' see ',
      'https://a.org',
      'https://a.org',
      ' ok',
    ]);
  });

  it('styles mentions and highlights a mention of the current user', async () => {
    resetState({
      members: [
        {id: 'user1', name: 'Me'},
        {id: 'a1', name: 'Alice'},
      ],
      messages: [msg('m1', {text: 'hi @Me and @Alice'})],
    });
    const root = await render();
    const me = root.findAll(
      n => n.type === 'Text' && n.props.children === '@Me',
    );
    const alice = root.findAll(
      n => n.type === 'Text' && n.props.children === '@Alice',
    );
    expect(styleOf(me[0]).backgroundColor).toBe('#FFF9C4');
    expect(styleOf(alice[0]).backgroundColor).toBeUndefined();
    expect(styleOf(alice[0]).color).toBe('#1E88E5');
  });

  it('opens links when pressed', async () => {
    const root = await renderOne({text: 'see https://aa.org/x now'});
    const link = root.findAll(
      n => n.type === 'Text' && n.props.children === 'https://aa.org/x',
    )[0];
    expect(styleOf(link).textDecorationLine).toBe('underline');
    act(() => {
      link.props.onPress();
    });
    expect(Linking.openURL).toHaveBeenCalledWith('https://aa.org/x');
  });

  it('shows the quoted message of a reply', async () => {
    const root = await renderOne({
      replyTo: {messageId: 'm0', senderName: 'Bob', text: 'earlier words'},
    });
    expect(hasText(root, 'Bob')).toBe(true);
    expect(hasText(root, 'earlier words')).toBe(true);
  });

  it("shows the sender's initial without a photo, and their name", async () => {
    const root = await renderOne({senderName: 'alice'});
    expect(texts(root)).toContain('A');
    expect(texts(root)).toContain('alice');
  });

  it('shows no sender name or avatar on your own message', async () => {
    const root = await renderOne({senderId: 'user1', senderName: 'Me'});
    expect(texts(root)).not.toContain('Me');
    expect(texts(root)).not.toContain('M');
  });
});

describe('GroupChatScreen — reactions', () => {
  it('shows each non-empty reaction with its count', async () => {
    const root = await renderOne({
      reactions: {heart: ['a', 'b'], laugh: [], mystery: ['c']},
    });
    const all = texts(root);
    expect(all).toContain('❤️');
    expect(all).toContain('2');
    expect(all).not.toContain('😂');
    expect(all).toContain('👍');
    expect(all).toContain('1');
  });

  it('shows no reaction row when nobody reacted', async () => {
    const root = await renderOne({reactions: {heart: []}});
    expect(texts(root)).not.toContain('❤️');
  });
});

describe('GroupChatScreen — attachments', () => {
  it('describes file attachments by name and size, and opens them', async () => {
    const root = await renderOne({
      text: undefined,
      attachments: [
        {type: 'file', url: 'u1', name: 'minutes.pdf', size: 2048},
        {type: 'file', url: 'u2', size: 500},
        {type: 'file', url: 'u3', name: 'big.zip', size: 3 * 1024 * 1024},
      ],
    });
    const all = texts(root);
    expect(all).toEqual(
      expect.arrayContaining([
        'minutes.pdf',
        '2.0 KB',
        'Document',
        '500 B',
        'big.zip',
        '3.0 MB',
      ]),
    );
    pressAncestor(root.findAll(n => n.props.children === 'minutes.pdf')[0]);
    expect(Linking.openURL).toHaveBeenCalledWith('u1');
  });

  it('shows a voice note duration and plays it', async () => {
    const root = await renderOne({
      attachments: [{type: 'voice', url: 'v1', duration: 65}],
    });
    expect(texts(root)).toContain('1:05');
    pressAncestor(icon(root, 'play')[0]);
    expect(Linking.openURL).toHaveBeenCalledWith('v1');
  });

  it('falls back to a generic link for other attachment types', async () => {
    const root = await renderOne({
      attachments: [{type: 'video' as any, url: 'x1'}],
    });
    const label = root.findAll(n => n.props.children === 'View Attachment')[0];
    pressAncestor(label);
    expect(Linking.openURL).toHaveBeenCalledWith('x1');
  });
});

describe('GroupChatScreen — image viewer', () => {
  async function openViewer() {
    const root = await renderOne({attachments: [{type: 'image', url: IMG}]});
    expect(modal(root)).toHaveLength(0);
    pressAncestor(withSource(root, IMG)[0]);
    return root;
  }

  it('opens the tapped image full screen', async () => {
    const root = await openViewer();
    expect(modal(root).length).toBeGreaterThan(0);
    expect(modal(root)[0].props.visible).toBe(true);
    expect(withSource(root, IMG)).toHaveLength(2);
  });

  it('closes from the close button', async () => {
    const root = await openViewer();
    pressAncestor(icon(modal(root)[0], 'close')[0]);
    expect(modal(root)).toHaveLength(0);
  });

  it('closes when the image is tapped', async () => {
    const root = await openViewer();
    pressAncestor(withSource(modal(root)[0], IMG)[0]);
    expect(modal(root)).toHaveLength(0);
  });

  it('closes on the hardware back button', async () => {
    const root = await openViewer();
    act(() => modal(root)[0].props.onRequestClose());
    expect(modal(root)).toHaveLength(0);
  });

  it('opens the image URL from the download button', async () => {
    const root = await openViewer();
    pressAncestor(icon(modal(root)[0], 'download')[0]);
    expect(Linking.openURL).toHaveBeenCalledWith(IMG);
    expect(modal(root).length).toBeGreaterThan(0);
  });
});
