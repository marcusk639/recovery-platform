/**
 * EditMeetingMinutesScreen: the Agenda Items section. Adding, editing,
 * choosing an outcome and removing items, and what each sends on save.
 */
import {
  RECORD,
  fullRecord,
  render,
  savedPayloads,
  seedDoc,
  setUp,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  input,
  inputs,
  press,
  pressID,
  pressText,
  pressableOf,
  removeButtons,
  styleOf,
  textNodes,
  texts,
  type,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

const OUTCOMES = ['no action', 'voted', 'tabled', 'information only'];
const add = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'add-agenda-item-button');
const save = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'save-minutes-button');
const titles = (root: Parameters<typeof inputs>[0]) =>
  inputs(root)
    .filter(n => n.props.placeholder === 'Title')
    .map(n => n.props.value);
const selected = (root: Parameters<typeof inputs>[0], label: string, i = 0) =>
  styleOf(pressableOf(textNodes(root, label)[i])).backgroundColor === '#2196F3';

describe('adding', () => {
  it('shows the section and the add button with no items', async () => {
    const tree = await render();
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Agenda Items', 'Add Agenda Item']),
    );
    expect(inputs(tree.root).some(n => n.props.placeholder === 'Title')).toBe(
      false,
    );
  });

  it('adds a blank item with every outcome pill and no action selected', async () => {
    const tree = await render();
    await add(tree.root);
    expect(texts(tree.root)).toContain('Item 1');
    expect(input(tree.root, 'Title').props.value).toBe('');
    expect(input(tree.root, 'Notes...').props.value).toBe('');
    expect(input(tree.root, 'Notes...').props.multiline).toBe(true);
    OUTCOMES.forEach(label =>
      expect(textNodes(tree.root, label)).toHaveLength(1),
    );
    expect(OUTCOMES.map(label => selected(tree.root, label))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('numbers items in order and sends a time-based item id', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Item 1', 'Item 2']),
    );
    await save(tree.root);
    const items = savedPayloads()[0].minutes.agendaItems;
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      itemId: expect.stringMatching(/^item_\d+$/),
      title: '',
      notes: '',
      outcome: 'no_action',
    });
    expect(items[0].itemId).not.toBe(items[1].itemId);
  });

  it('appends after items loaded from the record', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    await add(tree.root);
    expect(titles(tree.root)).toEqual(['Test Agenda 1', '']);
  });
});

describe('editing', () => {
  it('sends the typed title and notes for the right item', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    await type(input(tree.root, 'Title', 1), 'Test Agenda 2');
    await type(input(tree.root, 'Notes...', 1), 'Test notes 2');
    await type(input(tree.root, 'Title', 0), 'Test Agenda 1');
    await save(tree.root);
    const items = savedPayloads()[0].minutes.agendaItems;
    expect(items.map((i: {title: string}) => i.title)).toEqual([
      'Test Agenda 1',
      'Test Agenda 2',
    ]);
    expect(items.map((i: {notes: string}) => i.notes)).toEqual([
      '',
      'Test notes 2',
    ]);
  });

  it.each([
    ['voted', 'voted'],
    ['tabled', 'tabled'],
    ['information only', 'information_only'],
    ['no action', 'no_action'],
  ])('choosing %p selects it and sends %p', async (label, value) => {
    const tree = await render();
    await add(tree.root);
    await pressText(tree.root, 'tabled');
    await pressText(tree.root, label);
    expect(OUTCOMES.map(l => selected(tree.root, l))).toEqual(
      OUTCOMES.map(l => l === label),
    );
    await save(tree.root);
    expect(savedPayloads()[0].minutes.agendaItems[0].outcome).toBe(value);
  });

  it('changes the outcome of only the pressed item', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    await pressText(tree.root, 'voted', 1);
    expect(selected(tree.root, 'voted', 0)).toBe(false);
    expect(selected(tree.root, 'voted', 1)).toBe(true);
    await save(tree.root);
    expect(
      savedPayloads()[0].minutes.agendaItems.map(
        (i: {outcome: string}) => i.outcome,
      ),
    ).toEqual(['no_action', 'voted']);
  });

  it('shows the stored outcome as selected', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    expect(OUTCOMES.map(l => selected(tree.root, l))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
});

describe('removing', () => {
  it('removes the pressed item and renumbers the rest', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    await add(tree.root);
    await type(input(tree.root, 'Title', 0), 'A');
    await type(input(tree.root, 'Title', 1), 'B');
    await type(input(tree.root, 'Title', 2), 'C');

    await press(removeButtons(tree.root)[1]);
    expect(titles(tree.root)).toEqual(['A', 'C']);
    expect(texts(tree.root)).toContain('Item 2');
    expect(texts(tree.root)).not.toContain('Item 3');

    await save(tree.root);
    expect(
      savedPayloads()[0].minutes.agendaItems.map(
        (i: {title: string}) => i.title,
      ),
    ).toEqual(['A', 'C']);
  });

  it('removes the last remaining item', async () => {
    const tree = await render();
    await add(tree.root);
    await press(removeButtons(tree.root)[0]);
    expect(texts(tree.root)).not.toContain('Item 1');
    await save(tree.root);
    expect(savedPayloads()[0].minutes.agendaItems).toEqual([]);
  });
});
