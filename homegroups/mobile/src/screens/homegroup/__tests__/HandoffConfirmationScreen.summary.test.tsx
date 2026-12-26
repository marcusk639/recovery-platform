/**
 * HandoffConfirmationScreen: the accepted-handoff summary (banner, timeline,
 * balances and their change, the two people, notes, warning).
 */
import {
  icons,
  mockState,
  render,
  setHandoff,
  setUp,
  styleOf,
  textNode,
  texts,
  viewOf,
} from '../../../__tests__/handoffConfirmationHarness';

setUp();

const WARNING =
  'Once completed, you will no longer have treasurer access. This action cannot be undone.';

const setBalances = (atHandoff: number, current: number | undefined) => {
  setHandoff({balanceAtHandoff: atHandoff});
  mockState.stats.g1 =
    current === undefined ? undefined : {groupId: 'g1', balance: current};
};

/** The Text that ends with "since handoff initiated", or undefined. */
const changeText = (root: Parameters<typeof texts>[0]) =>
  texts(root).find(t => t.endsWith(' since handoff initiated'));

it('renders every section of an accepted handoff, in order', async () => {
  const tree = await render();

  expect(texts(tree.root)).toEqual([
    'Ready to Complete',
    'Bailey Sample has accepted the treasurer role',
    'Handoff Timeline',
    'Initiated',
    'Jan 10, 2026 9:05 AM',
    'Accepted',
    'Jan 12, 2026 2:30 PM',
    'Complete',
    'Awaiting your confirmation',
    'Balance Summary',
    'At Initiation',
    '$100.00',
    'Jan 10',
    'Current',
    '$100.00',
    'Today',
    'Transfer Details',
    'A',
    'Alex Example',
    'Current',
    'B',
    'Bailey Sample',
    'New',
    WARNING,
    'Cancel',
    'Complete Handoff',
  ]);
  expect(icons(tree.root)).toEqual([
    {name: 'check-circle', size: 32, color: '#4CAF50'},
    {name: 'arrow-right', size: 24, color: '#757575'},
    {name: 'arrow-right', size: 24, color: '#1976D2'},
    {name: 'alert', size: 20, color: '#F57C00'},
    {name: 'close', size: 20, color: '#F44336'},
    {name: 'check-all', size: 20, color: '#FFFFFF'},
  ]);
});

it('shows "Pending" as the accepted time when acceptedAt is missing', async () => {
  setHandoff({acceptedAt: undefined});
  const tree = await render();

  const all = texts(tree.root);
  expect(all[all.indexOf('Accepted') + 1]).toBe('Pending');
});

describe('balance amounts', () => {
  it.each([
    [0, '$0.00'],
    [7, '$7.00'],
    [12.5, '$12.50'],
    [0.005, '$0.01'],
    [1.005, '$1.00'],
    [99.999, '$100.00'],
    [1234567.891, '$1234567.89'],
    [-12.5, '$-12.50'],
  ])('formats a current balance of %p as %s', async (balance, shown) => {
    mockState.stats.g1 = {groupId: 'g1', balance};
    const tree = await render();

    const all = texts(tree.root);
    expect(all[all.indexOf('Current') + 1]).toBe(shown);
  });

  it.each([
    [0, '$0.00'],
    [250.4, '$250.40'],
    [-3, '$-3.00'],
  ])(
    'formats a balance at initiation of %p as %s',
    async (atHandoff, shown) => {
      setHandoff({balanceAtHandoff: atHandoff});
      const tree = await render();

      const all = texts(tree.root);
      expect(all[all.indexOf('At Initiation') + 1]).toBe(shown);
    },
  );

  it('shows $0.00 as the current balance when stats are not loaded', async () => {
    mockState.stats = {};
    const tree = await render();

    const all = texts(tree.root);
    expect(all[all.indexOf('Current') + 1]).toBe('$0.00');
  });

  it('reads the stats of the route group', async () => {
    mockState.stats = {other: {groupId: 'other', balance: 999}};
    const tree = await render();

    expect(texts(tree.root)).not.toContain('$999.00');
  });
});

describe('balance change since initiation', () => {
  it('shows a green "+" banner when the balance went up', async () => {
    setBalances(100, 150);
    const tree = await render();

    const node = textNode(tree.root, '+$50.00 since handoff initiated');
    expect(styleOf(node).color).toBe('#2E7D32');
    expect(styleOf(viewOf(node)).backgroundColor).toBe('#E8F5E9');
    expect(icons(tree.root)).toContainEqual({
      name: 'trending-up',
      size: 16,
      color: '#2E7D32',
    });
  });

  it('shows a red banner with the sign inside the amount when it went down', async () => {
    setBalances(100, 75.5);
    const tree = await render();

    const node = textNode(tree.root, '$-24.50 since handoff initiated');
    expect(styleOf(node).color).toBe('#C62828');
    expect(styleOf(viewOf(node)).backgroundColor).toBe('#FFEBEE');
    expect(icons(tree.root)).toContainEqual({
      name: 'trending-down',
      size: 16,
      color: '#C62828',
    });
  });

  it('subtracts the balance at initiation from the current balance', async () => {
    setBalances(40.25, 10);
    const tree = await render();

    expect(changeText(tree.root)).toBe('$-30.25 since handoff initiated');
  });

  it('shows the full drop when the current balance is zero', async () => {
    setBalances(100, 0);
    const tree = await render();

    expect(changeText(tree.root)).toBe('$-100.00 since handoff initiated');
  });

  it('shows the whole current balance when the balance at initiation is 0', async () => {
    setBalances(0, 20);
    const tree = await render();

    expect(changeText(tree.root)).toBe('+$20.00 since handoff initiated');
  });

  it('shows a one-cent change', async () => {
    setBalances(10, 10.01);
    const tree = await render();

    expect(changeText(tree.root)).toBe('+$0.01 since handoff initiated');
  });

  it('shows no banner when the balance is unchanged', async () => {
    setBalances(100, 100);
    const tree = await render();

    expect(changeText(tree.root)).toBeUndefined();
    expect(icons(tree.root).map(i => i.name)).not.toContain('trending-up');
    expect(icons(tree.root).map(i => i.name)).not.toContain('trending-down');
  });

  it('shows no banner when the stats are not loaded, whatever the old balance', async () => {
    setBalances(100, undefined);
    const tree = await render();

    expect(changeText(tree.root)).toBeUndefined();
  });

  it('shows a "$-0.00" banner for a float-only difference (pre-existing)', async () => {
    setBalances(0.1 + 0.2, 0.3);
    const tree = await render();

    expect(changeText(tree.root)).toBe('$-0.00 since handoff initiated');
  });
});

describe('transfer details', () => {
  it('shows each person under the first character of their name', async () => {
    setHandoff({previousTreasurerName: 'zed one', newTreasurerName: 'Quinn'});
    const tree = await render();

    const all = texts(tree.root);
    const start = all.indexOf('Transfer Details');
    expect(all.slice(start + 1, start + 7)).toEqual([
      'z',
      'zed one',
      'Current',
      'Q',
      'Quinn',
      'New',
    ]);
  });

  it('colours the new treasurer avatar blue and the current one grey', async () => {
    const tree = await render();

    const current = viewOf(textNode(tree.root, 'A'));
    const next = viewOf(textNode(tree.root, 'B'));
    expect(styleOf(current).backgroundColor).toBe('#9E9E9E');
    expect(styleOf(next).backgroundColor).toBe('#1976D2');
  });

  it('shows an empty avatar for an empty name', async () => {
    setHandoff({previousTreasurerName: ''});
    const tree = await render();

    const all = texts(tree.root);
    const start = all.indexOf('Transfer Details');
    expect(all.slice(start + 1, start + 4)).toEqual(['', '', 'Current']);
  });
});

describe('transition notes', () => {
  it('shows the notes when present', async () => {
    setHandoff({transitionNotes: 'Keys are in the box.'});
    const tree = await render();

    const all = texts(tree.root);
    const at = all.indexOf('Your Transition Notes');
    expect(at).toBeGreaterThan(all.indexOf('Transfer Details'));
    expect(all[at + 1]).toBe('Keys are in the box.');
    expect(all[at + 2]).toBe(WARNING);
  });

  it.each([undefined, ''])('hides the section for notes of %p', async notes => {
    setHandoff({transitionNotes: notes});
    const tree = await render();

    expect(texts(tree.root)).not.toContain('Your Transition Notes');
  });
});
