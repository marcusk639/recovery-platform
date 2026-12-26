/**
 * ElectionDetailScreen characterization: the closed phase. Winner and tie
 * banners, vote counts and percentages, and the admin's winner assignment
 * (one Firestore batch: the service position holder plus the election flag).
 */
import {act} from 'react-test-renderer';
import {
  alerts,
  baseElection,
  failNext,
  flush,
  getOpLog,
  holdLoads,
  nominee,
  readDoc,
  READ,
  renderScreen,
  resetHarness,
  seedDoc,
  SERVER_TS,
} from '../../../__tests__/electionDetailHarness';
import {
  buttonLabels,
  flat,
  hasText,
  isDisabled,
  press,
  pressableFor,
  textNode,
  texts,
} from '../../../__tests__/electionDetailQueries';

beforeEach(() => resetHarness({admin: true}));
afterEach(() => jest.restoreAllMocks());

const ASSIGN = 'Assign Winner to Position';
const ASSIGNED = 'Winner assigned to position';
const result = (fields: Record<string, unknown> = {}) => ({
  winnerId: 'n-a',
  winnerName: 'Nominee A',
  counts: {'n-a': 2, 'n-b': 1},
  totalVotes: 3,
  totalEligible: 5,
  tied: false,
  ...fields,
});
const closed = (r: Record<string, unknown> = {}, fields = {}) =>
  baseElection({status: 'closed', result: result(r), ...fields});

/** Each result row as [name, bar width, count label]. */
const rows = (root: import('react-test-renderer').ReactTestInstance) =>
  root
    .findAll(n => n.type === 'View' && flat(n).height === '100%')
    .map(bar => {
      let row = bar.parent!;
      while (texts(row).length < 2) {
        row = row.parent!;
      }
      const [name, count] = texts(row);
      return [name, flat(bar).width, count];
    });

describe('banners', () => {
  it('announces the winner and position', async () => {
    const tree = await renderScreen(closed());

    expect(hasText(tree.root, 'Nominee A elected as GSR')).toBe(true);
    expect(hasText(tree.root, 'Election tied — admin will determine next steps'))
      .toBe(false);
    const icon = tree.root.findAll(n => n.type === 'Icon')[0];
    expect([icon.props.name, icon.props.color]).toEqual([
      'check-circle',
      '#4CAF50',
    ]);
  });

  it('shows the tie banner instead when tied', async () => {
    const tree = await renderScreen(closed({tied: true, winnerId: null}));

    expect(hasText(tree.root, 'Election tied — admin will determine next steps'))
      .toBe(true);
    expect(texts(tree.root).some(t => t.includes('elected as'))).toBe(false);
    const icon = tree.root.findAll(n => n.type === 'Icon')[0];
    expect([icon.props.name, icon.props.color]).toEqual(['equal', '#E65100']);
  });

  it('prints "null elected as" for an untied result with no winner', async () => {
    const tree = await renderScreen(
      closed({winnerId: null, winnerName: null, counts: {}, totalVotes: 0}),
    );

    expect(hasText(tree.root, ' elected as GSR')).toBe(true);
  });
});

describe('vote counts', () => {
  it('shows each nominee count, rounded share and bar', async () => {
    const tree = await renderScreen(closed());

    expect(rows(tree.root)).toEqual([
      ['Nominee A', '67%', '2 (67%)'],
      ['Nominee B', '33%', '1 (33%)'],
    ]);
    expect(hasText(tree.root, '3 of 5 members voted')).toBe(true);
  });

  it('counts a nominee missing from counts as 0', async () => {
    const tree = await renderScreen(closed({counts: {'n-a': 3}}));

    expect(rows(tree.root)[1]).toEqual(['Nominee B', '0%', '0 (0%)']);
  });

  it('shows 0% for everyone when nobody voted', async () => {
    const tree = await renderScreen(
      closed({counts: {}, totalVotes: 0, totalEligible: 4}),
    );

    expect(rows(tree.root)).toEqual([
      ['Nominee A', '0%', '0 (0%)'],
      ['Nominee B', '0%', '0 (0%)'],
    ]);
    expect(hasText(tree.root, '0 of 4 members voted')).toBe(true);
  });

  it('rounds half up and leaves out withdrawn nominees', async () => {
    const tree = await renderScreen(
      closed(
        {counts: {'n-a': 1, 'n-b': 7, 'n-c': 1}, totalVotes: 8},
        {nominees: [nominee('n-a'), nominee('n-b', {withdrawn: true}), nominee('n-c')]},
      ),
    );

    expect(rows(tree.root)).toEqual([
      ['Nominee A', '13%', '1 (13%)'],
      ['Nominee C', '13%', '1 (13%)'],
    ]);
  });

  it('highlights only the winner row in green and bold', async () => {
    const tree = await renderScreen(closed());
    const bars = tree.root.findAll(
      n => n.type === 'View' && flat(n).height === '100%',
    );

    expect(bars.map(b => flat(b).backgroundColor)).toEqual([
      '#4CAF50',
      '#BDBDBD',
    ]);
    expect(flat(textNode(tree.root, 'Nominee A'))).toMatchObject({
      fontWeight: '700',
      color: '#2E7D32',
    });
    expect(flat(textNode(tree.root, 'Nominee B'))).toEqual({
      fontSize: 14,
      color: '#424242',
      width: 100,
      flexShrink: 0,
    });
  });

  it('highlights no row on a tie', async () => {
    const tree = await renderScreen(closed({tied: true, winnerId: null}));
    const bars = tree.root.findAll(
      n => n.type === 'View' && flat(n).height === '100%',
    );

    expect(bars.map(b => flat(b).backgroundColor)).toEqual([
      '#BDBDBD',
      '#BDBDBD',
    ]);
  });
});

describe('assign winner: who sees it', () => {
  it.each([
    ['an admin, untied, not yet assigned', {admin: true}, {}, {}, true],
    ['a non-admin', {admin: false}, {}, {}, false],
    ['an admin on a tie', {admin: true}, {tied: true}, {}, false],
    ['an admin once assigned', {admin: true}, {}, {winnerAssigned: true}, false],
  ])('%s', async (_label, who, r, fields, shown) => {
    resetHarness(who);
    const tree = await renderScreen(closed(r, fields));

    expect(hasText(tree.root, ASSIGN)).toBe(shown);
  });

  it('shows the assigned banner to everyone once assigned', async () => {
    resetHarness({admin: false});
    const tree = await renderScreen(closed({}, {winnerAssigned: true}));

    expect(hasText(tree.root, ASSIGNED)).toBe(true);
    const icons = tree.root.findAll(n => n.type === 'Icon');
    expect(icons.map(i => [i.props.name, i.props.size])).toContainEqual([
      'check',
      16,
    ]);
  });

  it('shows the assigned banner even on a tie, and no assign button', async () => {
    const tree = await renderScreen(closed({tied: true}, {winnerAssigned: true}));

    expect(hasText(tree.root, ASSIGNED)).toBe(true);
    expect(buttonLabels(tree.root)).toEqual([]);
  });

  it('does not show the banner before assignment', async () => {
    const tree = await renderScreen(closed());

    expect(hasText(tree.root, ASSIGNED)).toBe(false);
  });
});

describe('assign winner: the write', () => {
  beforeEach(() => seedDoc('groups/g1/servicePositions/pos-1', {name: 'GSR'}));

  it('batches the position holder and the election flag, then reloads', async () => {
    const tree = await renderScreen(closed());
    await press(tree.root, ASSIGN);

    expect(getOpLog()).toEqual([
      READ,
      {
        op: 'batch.update',
        path: 'groups/g1/servicePositions/pos-1',
        data: {
          currentHolderId: 'n-a',
          currentHolderName: 'Nominee A',
          updatedAt: SERVER_TS,
        },
      },
      {
        op: 'batch.update',
        path: 'group_elections/e1',
        data: {winnerAssigned: true, updatedAt: SERVER_TS},
      },
      {op: 'batch.commit', path: ''},
      READ,
    ]);
    expect(alerts()).toEqual([
      ['Success', 'Nominee A has been assigned to GSR.'],
    ]);
    expect(readDoc('group_elections/e1')!.winnerAssigned).toBe(true);
    expect(hasText(tree.root, ASSIGNED)).toBe(true);
    expect(hasText(tree.root, ASSIGN)).toBe(false);
  });

  it('does nothing when the result has no winner id', async () => {
    const tree = await renderScreen(closed({winnerId: null}));
    await press(tree.root, ASSIGN);

    expect(getOpLog()).toEqual([READ]);
    expect(alerts()).toEqual([]);
  });

  it('alerts the error message and does not reload on failure', async () => {
    const tree = await renderScreen(closed());
    failNext('batch.commit', new Error('Permission denied'));
    await press(tree.root, ASSIGN);

    expect(alerts()).toEqual([['Error', 'Permission denied']]);
    expect(getOpLog().filter(e => e.op === 'get')).toHaveLength(1);
    expect(isDisabled(pressableFor(tree.root, ASSIGN))).toBe(false);
  });

  it('falls back to "Failed to assign winner." without a message', async () => {
    const tree = await renderScreen(closed());
    failNext('batch.commit', {});
    await press(tree.root, ASSIGN);

    expect(alerts()).toEqual([['Error', 'Failed to assign winner.']]);
  });

  it('disables the button until the reload finishes', async () => {
    const tree = await renderScreen(closed());
    const gate = holdLoads();
    await act(async () => {
      pressableFor(tree.root, ASSIGN).props.onClick();
      await flush();
    });

    expect(isDisabled(pressableFor(tree.root, ASSIGN))).toBe(true);
    await gate.release();
  });
});
