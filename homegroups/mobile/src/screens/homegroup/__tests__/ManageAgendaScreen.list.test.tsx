import {StyleSheet} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  cardTitles,
  icons,
  item,
  mockDispatch,
  mockNavigate,
  mockRouteParams,
  render,
  rerender,
  resetState,
  selectAgendaItems,
  selectMembersByGroupId,
  setUp,
  textNode,
  texts,
  threeItems,
  withItems,
} from '../../../__tests__/manageAgendaHarness';

// Characterization tests: what the agenda list renders for each state.
setUp();

/** The nth host View above a node (1 = the closest). */
function viewAbove(node: ReactTestInstance, nth = 1): ReactTestInstance {
  let current: ReactTestInstance | null = node.parent;
  let seen = 0;
  while (current) {
    if (current.type === 'View' && ++seen === nth) {
      return current;
    }
    current = current.parent;
  }
  throw new Error('no View above');
}

const bg = (node: ReactTestInstance) =>
  StyleSheet.flatten(viewAbove(node).props.style)?.backgroundColor;

describe('ManageAgendaScreen — data sources', () => {
  it('reads the agenda of the route meetingId and the members of the route groupId', async () => {
    Object.assign(mockRouteParams, {groupId: 'group-9', meetingId: 'meet-9'});
    await render();
    expect(
      (selectAgendaItems as jest.Mock).mock.calls.map(c => c[1]),
    ).toContain('meet-9');
    expect(
      (selectAgendaItems as jest.Mock).mock.calls.every(c => c[1] === 'meet-9'),
    ).toBe(true);
    expect(
      (selectMembersByGroupId as jest.Mock).mock.calls.every(
        c => c[1] === 'group-9',
      ),
    ).toBe(true);
  });

  it('dispatches nothing and navigates nowhere on mount', async () => {
    withItems(threeItems());
    await render();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('ManageAgendaScreen — role gating', () => {
  it('has none: every editing control renders from route params alone', async () => {
    withItems(threeItems());
    const root = await render();
    expect(icons(root, 'plus')).toHaveLength(1);
    expect(icons(root, 'pencil')).toHaveLength(3);
    expect(icons(root, 'delete')).toHaveLength(3);
    expect(icons(root, 'chevron-up')).toHaveLength(3);
    expect(icons(root, 'chevron-down')).toHaveLength(3);
  });
});

describe('ManageAgendaScreen — empty state', () => {
  it('shows the empty message when the meeting has no agenda', async () => {
    const root = await render();
    expect(texts(root)).toEqual([
      'No Agenda Items',
      'Tap the button below to add items to the agenda.',
    ]);
    expect(icons(root, 'clipboard-text-outline')).toHaveLength(1);
    expect(icons(root, 'clipboard-text-outline')[0].props).toMatchObject({
      size: 64,
      color: '#BDBDBD',
    });
  });

  it('still shows the add button when empty', async () => {
    const root = await render();
    expect(icons(root, 'plus')).toHaveLength(1);
    expect(icons(root, 'plus')[0].props).toMatchObject({
      size: 24,
      color: '#FFFFFF',
    });
  });

  it('hides the empty message once items exist', async () => {
    withItems([item()]);
    const root = await render();
    expect(textNode(root, 'No Agenda Items')).toBeUndefined();
  });

  it('shows no modal until one is opened', async () => {
    const root = await render();
    expect(textNode(root, 'Add Agenda Item')).toBeUndefined();
    expect(textNode(root, 'Select Presenter')).toBeUndefined();
  });
});

describe('ManageAgendaScreen — cards', () => {
  it('numbers cards 1..n in store order, not by the order field', async () => {
    withItems([
      item({id: 'x', title: 'Fake Item Late', order: 7}),
      item({id: 'y', title: 'Fake Item Early', order: 0}),
    ]);
    const root = await render();
    expect(cardTitles(root)).toEqual(['Fake Item Late', 'Fake Item Early']);
    expect(texts(root).filter(t => /^\d+$/.test(t))).toEqual(['1', '2']);
  });

  it('renders each card as number, title, type, presenter', async () => {
    withItems([item({timeAllotted: 15})]);
    const root = await render();
    expect(texts(root)).toEqual([
      '1',
      'Fake Item One',
      'New Business',
      '15 min',
      'Presenter: Fake Member A',
    ]);
  });

  it.each([
    ['old_business', 'Old Business', '#9E9E9E'],
    ['new_business', 'New Business', '#2196F3'],
    ['report', 'Report', '#4CAF50'],
    ['election', 'Election', '#FF9800'],
    ['other', 'Other', '#757575'],
    ['mystery_kind', 'mystery_kind', '#757575'],
  ])('type %s shows label %s on %s', async (t, label, color) => {
    withItems([item({type: t})]);
    const root = await render();
    const badge = textNode(root, label);
    expect(badge).toBeDefined();
    expect(bg(badge)).toBe(color);
  });

  it('omits the minutes when timeAllotted is undefined', async () => {
    withItems([item()]);
    const root = await render();
    expect(texts(root).some(t => t.endsWith(' min'))).toBe(false);
  });

  it('renders a bare 0 (not "0 min") when timeAllotted is 0', async () => {
    withItems([item({timeAllotted: 0})]);
    const root = await render();
    expect(texts(root).some(t => t.endsWith(' min'))).toBe(false);
    const meta = viewAbove(textNode(root, 'New Business'), 2);
    expect(meta.props.children).toContain(0);
  });

  it('shows a one-minute allotment as "1 min"', async () => {
    withItems([item({timeAllotted: 1})]);
    expect(texts(await render())).toContain('1 min');
  });

  it('finds the presenter by member userId', async () => {
    withItems([item({presenter: 'member-b'})]);
    expect(texts(await render())).toContain('Presenter: Fake Member B');
  });

  it('finds the presenter by member document id', async () => {
    withItems([item({presenter: 'doc-a'})]);
    expect(texts(await render())).toContain('Presenter: Fake Member A');
  });

  it('shows Unknown for a presenter who is not a member', async () => {
    withItems([item({presenter: 'not-a-member'})]);
    expect(texts(await render())).toContain('Presenter: Unknown');
  });

  it('shows Unknown for a member with no name', async () => {
    resetState({
      agenda: {'meeting-1': [item({presenter: 'nameless'})]},
      members: {'group-1': [{id: 'nameless'}]},
    });
    expect(texts(await render())).toContain('Presenter: Unknown');
  });

  it('shows Unknown when the group has no members loaded', async () => {
    resetState({agenda: {'meeting-1': [item()]}, members: {}});
    expect(texts(await render())).toContain('Presenter: Unknown');
  });

  it('gives every card edit and delete icons', async () => {
    withItems(threeItems());
    const root = await render();
    expect(icons(root, 'pencil').map(i => i.props.color)).toEqual(
      Array(3).fill('#2196F3'),
    );
    expect(icons(root, 'delete').map(i => i.props.color)).toEqual(
      Array(3).fill('#F44336'),
    );
  });

  it('re-renders when the store agenda changes', async () => {
    withItems([item()]);
    const root = await render();
    withItems(threeItems());
    await rerender();
    expect(cardTitles(root)).toEqual([
      'Fake Item One',
      'Fake Item Two',
      'Fake Item Three',
    ]);
  });
});
