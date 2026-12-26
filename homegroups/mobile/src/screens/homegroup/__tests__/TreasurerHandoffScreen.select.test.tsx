/**
 * TreasurerHandoffScreen selection view: header, search, member rows,
 * selecting and deselecting, and the selection footer.
 */
import renderer from 'react-test-renderer';
import {
  icons,
  messageInput,
  pressText,
  render,
  searchInput,
  seedDoc,
  seedMember,
  setUp,
  spinners,
  textNode,
  texts,
  type,
} from '../../../__tests__/treasurerHandoffHarness';

setUp();

const rowNames = (tree: renderer.ReactTestRenderer) =>
  texts(tree.root).filter(t =>
    ['Alpha', 'Beta', 'Gamma', 'ALPHONSE', 'Alpha Twin'].includes(t),
  );
const footer = (tree: renderer.ReactTestRenderer) =>
  texts(tree.root).filter(t => t.startsWith('Transfer to: '));
const rowOf = (tree: renderer.ReactTestRenderer, name: string) => {
  let node = textNode(tree.root, name);
  while (typeof node.props.onPress !== 'function') {
    node = node.parent!;
  }
  return node;
};
const flatStyle = (style: unknown) => Object.assign({}, ...[style].flat(3));

describe('header and search', () => {
  it('shows the title, the hint and an empty search box', async () => {
    const tree = await render();

    expect(texts(tree.root).slice(0, 2)).toEqual([
      'Transfer Treasurer Role',
      'Select a group member to transfer the treasurer role to.',
    ]);
    expect(icons(tree.root).slice(0, 2)).toEqual([
      expect.objectContaining({name: 'account-switch', size: 48}),
      expect.objectContaining({name: 'magnify', size: 20}),
    ]);
    expect(searchInput(tree.root).props.value).toBe('');
    expect(spinners(tree.root)).toEqual([]);
  });

  it('filters by a case-insensitive substring of the display name', async () => {
    seedMember('m4', {userId: 'u4'}, 'ALPHONSE');
    const tree = await render();

    await type(searchInput(tree.root), 'alph');
    expect(rowNames(tree)).toEqual(['Alpha', 'ALPHONSE']);

    await type(searchInput(tree.root), 'ETA');
    expect(rowNames(tree)).toEqual(['Beta']);
  });

  it('does not match on role', async () => {
    const tree = await render();
    await type(searchInput(tree.root), 'GSR');
    expect(rowNames(tree)).toEqual([]);
  });

  it('says no match when the search finds nothing, and recovers when cleared', async () => {
    const tree = await render();

    await type(searchInput(tree.root), 'zzz');
    expect(texts(tree.root)).toContain(
      'No members found matching your search.',
    );
    expect(texts(tree.root)).not.toContain('No other members in this group.');

    await type(searchInput(tree.root), '');
    expect(rowNames(tree)).toEqual(['Alpha', 'Beta']);
  });

  it('says there are no other members when the group has only the treasurer', async () => {
    seedDoc('members/m2', {groupId: 'elsewhere'});
    seedDoc('members/m3', {groupId: 'elsewhere'});
    const tree = await render();

    expect(texts(tree.root)).toContain('No other members in this group.');
    expect(rowNames(tree)).toEqual([]);
  });
});

describe('member rows', () => {
  it('shows a grey account icon, the name and the role only when set', async () => {
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Transfer Treasurer Role',
      'Select a group member to transfer the treasurer role to.',
      'Alpha',
      'GSR',
      'Beta',
    ]);
    expect(icons(tree.root).filter(i => i.name === 'account')).toEqual([
      expect.objectContaining({size: 24, color: '#757575'}),
      expect.objectContaining({size: 24, color: '#757575'}),
    ]);
    expect(icons(tree.root).some(i => i.name === 'check-circle')).toBe(false);
  });

  it('marks the selected row with a blue icon, blue name, check and highlight', async () => {
    const tree = await render();

    await pressText(tree, 'Alpha');

    expect(
      icons(tree.root)
        .filter(i => i.name === 'account')
        .map(i => i.color),
    ).toEqual(['#1976D2', '#757575']);
    expect(icons(tree.root).filter(i => i.name === 'check-circle')).toEqual([
      expect.objectContaining({size: 24, color: '#1976D2'}),
    ]);
    expect(flatStyle(textNode(tree.root, 'Alpha').props.style).color).toBe(
      '#1976D2',
    );
    expect(flatStyle(textNode(tree.root, 'Beta').props.style).color).toBe(
      '#212121',
    );
    expect(flatStyle(rowOf(tree, 'Alpha').props.style)).toMatchObject({
      borderColor: '#1976D2',
      backgroundColor: '#E3F2FD',
    });
    expect(flatStyle(rowOf(tree, 'Beta').props.style)).toMatchObject({
      borderColor: '#E0E0E0',
      backgroundColor: '#FFFFFF',
    });
  });
});

describe('selecting', () => {
  it('shows no footer until a member is chosen', async () => {
    const tree = await render();
    expect(footer(tree)).toEqual([]);
    expect(texts(tree.root)).not.toContain('Initiate Transfer');
  });

  it('opens the footer with the chosen name, an empty message and the button', async () => {
    const tree = await render();

    await pressText(tree, 'Beta');

    expect(footer(tree)).toEqual(['Transfer to: Beta']);
    const input = messageInput(tree.root);
    expect(input.props).toMatchObject({
      value: '',
      multiline: true,
      maxLength: 200,
    });
    expect(texts(tree.root)).toContain('Initiate Transfer');
    expect(icons(tree.root).filter(i => i.name === 'send')).toHaveLength(1);
  });

  it('pressing the selected member again deselects and closes the footer', async () => {
    const tree = await render();

    await pressText(tree, 'Alpha');
    await pressText(tree, 'Alpha');

    expect(footer(tree)).toEqual([]);
    expect(icons(tree.root).some(i => i.name === 'check-circle')).toBe(false);
  });

  it('pressing another member switches the selection', async () => {
    const tree = await render();

    await pressText(tree, 'Alpha');
    await pressText(tree, 'Beta');

    expect(footer(tree)).toEqual(['Transfer to: Beta']);
    expect(
      icons(tree.root).filter(i => i.name === 'check-circle'),
    ).toHaveLength(1);
  });

  it('selects by member document, so two rows for one person stay distinct', async () => {
    seedMember('m9', {userId: 'u2', name: 'Fake Twin'});
    seedDoc('users/u2', {displayName: 'Alpha Twin'});
    const tree = await render();

    await pressText(tree, 'Alpha Twin');

    expect(rowNames(tree)).toEqual(['Alpha Twin', 'Beta', 'Alpha Twin']);
    expect(
      icons(tree.root).filter(i => i.name === 'check-circle'),
    ).toHaveLength(1);
  });

  it('keeps the selection and the typed message while searching', async () => {
    const tree = await render();

    await pressText(tree, 'Alpha');
    await type(messageInput(tree.root), 'fake note');
    await type(searchInput(tree.root), 'beta');

    expect(rowNames(tree)).toEqual(['Beta']);
    expect(footer(tree)).toEqual(['Transfer to: Alpha']);
    expect(messageInput(tree.root).props.value).toBe('fake note');
  });
});
