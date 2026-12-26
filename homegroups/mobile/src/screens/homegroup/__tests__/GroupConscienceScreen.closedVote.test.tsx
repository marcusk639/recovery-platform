/**
 * GroupConscienceScreen: a closed vote's results card. The screen shows the
 * server's tally (result.counts, winner, quorumMet); it computes only the
 * percentages, rounding count / (totalVotes || 1).
 */
import {
  closedVote,
  mockState,
  render,
  setUp,
} from '../../../__tests__/groupConscienceHarness';
import {
  bareStrings,
  has,
  hasText,
  iconNames,
  one,
  styleOf,
  texts,
  textsIn,
} from '../../../__tests__/groupConscienceQueries';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();

type Result = Record<string, unknown>;
const RESULT: Result = {
  counts: {Yes: 2, No: 1},
  winner: 'Yes',
  quorumMet: true,
  totalVotes: 3,
  totalEligible: 5,
};

const card = async (result: Result | undefined, fields = {}) => {
  mockState.votes = [closedVote({result, ...fields})];
  const tree = await render();
  return {tree, card: one(tree.root, 'vote-closed-c1')};
};

/** Each option row as [option, "count (pct%)", bar width]. */
const rows = (c: ReactTestInstance) =>
  c
    .findAll(
      n =>
        n.type === 'View' &&
        styleOf(n).flexDirection === 'row' &&
        n.findAll(m => m.type === 'Text').length === 2 &&
        n.findAll(m => m.type === 'View' && typeof styleOf(m).width === 'string')
          .length === 1,
    )
    .map(row => {
      const [label, count] = row.findAll(n => n.type === 'Text');
      const bar = row.findAll(
        n => n.type === 'View' && typeof styleOf(n).width === 'string',
      )[0];
      return [texts(label)[0], texts(count)[0], styleOf(bar).width];
    });

const barColor = (c: ReactTestInstance, option: string) => {
  const row = c.findAll(
    n =>
      n.type === 'View' &&
      styleOf(n).flexDirection === 'row' &&
      n.findAll(m => m.type === 'Text' && texts(m)[0] === option).length > 0,
  );
  const bar = row[row.length - 1].findAll(
    n => n.type === 'View' && typeof styleOf(n).width === 'string',
  )[0];
  return styleOf(bar).backgroundColor;
};

describe('header', () => {
  it('shows the CLOSED badge, the title and no controls', async () => {
    const {card: c} = await card(RESULT);
    const t = textsIn(c, 'vote-closed-c1');
    expect(t[0]).toBe('CLOSED');
    expect(t).toContain('Fixture proposal C');
    expect(c.findAll(n => /^option-/.test(n.props.testID ?? ''))).toEqual([]);
    expect(t).not.toContain('Results hidden until vote is closed');
    expect(styleOf(c).borderLeftColor).toBe('#9E9E9E');
  });

  it('omits the date when closedAt is missing', async () => {
    const {card: c} = await card(RESULT, {closedAt: undefined});
    expect(textsIn(c, 'vote-closed-c1')[1]).toBe('Fixture proposal C');
  });
});

describe('winner or tie', () => {
  it('names the winner and highlights its row', async () => {
    const {card: c} = await card(RESULT);
    expect(textsIn(c, 'vote-closed-c1')).toContain('Result: Yes');
    expect(iconNames(c)).toEqual(['check-circle']);
    expect(barColor(c, 'Yes')).toBe('#4CAF50');
    expect(barColor(c, 'No')).toBe('#BDBDBD');
  });

  it.each([null, undefined, ''])(
    'shows a tie when winner is %p',
    async winner => {
      const {tree, card: c} = await card({...RESULT, winner});
      expect(textsIn(c, 'vote-closed-c1')).toContain('No clear winner (tie)');
      expect(
        textsIn(c, 'vote-closed-c1').some(t => t.startsWith('Result:')),
      ).toBe(false);
      expect(iconNames(c)).toEqual(['equal']);
      expect(barColor(c, 'Yes')).toBe('#BDBDBD');
      expect(bareStrings(tree.root)).toEqual([]);
    },
  );
});

describe('counts and percentages', () => {
  it('lists every option, zero for one nobody chose', async () => {
    const {card: c} = await card(RESULT);
    expect(rows(c)).toEqual([
      ['Yes', '2 (67%)', '67%'],
      ['No', '1 (33%)', '33%'],
      ['Abstain', '0 (0%)', '0%'],
    ]);
  });

  it('rounds half up', async () => {
    const {card: c} = await card({
      ...RESULT,
      counts: {Yes: 1, No: 7},
      winner: 'No',
      totalVotes: 8,
    });
    expect(rows(c)).toEqual([
      ['Yes', '1 (13%)', '13%'],
      ['No', '7 (88%)', '88%'],
      ['Abstain', '0 (0%)', '0%'],
    ]);
  });

  it('shows a two-way tie at 50% each', async () => {
    const {card: c} = await card({
      ...RESULT,
      counts: {Yes: 2, No: 2},
      winner: null,
      totalVotes: 4,
    });
    expect(rows(c).map(r => r[1])).toEqual(['2 (50%)', '2 (50%)', '0 (0%)']);
  });

  it('shows 100% for a unanimous vote', async () => {
    const {card: c} = await card({
      ...RESULT,
      counts: {Yes: 5},
      totalVotes: 5,
    });
    expect(rows(c)[0]).toEqual(['Yes', '5 (100%)', '100%']);
  });

  it('shows 0% everywhere when nobody voted', async () => {
    const {card: c} = await card({
      counts: {},
      winner: null,
      quorumMet: false,
      totalVotes: 0,
      totalEligible: 5,
    });
    expect(rows(c).map(r => r[1])).toEqual(['0 (0%)', '0 (0%)', '0 (0%)']);
  });

  it('divides by 1 when totalVotes is 0 but a count is not', async () => {
    const {card: c} = await card({...RESULT, counts: {Yes: 2}, totalVotes: 0});
    expect(rows(c)[0]).toEqual(['Yes', '2 (200%)', '200%']);
  });

  it('ignores counts for options not on the vote', async () => {
    const {card: c} = await card({...RESULT, counts: {Yes: 2, Maybe: 9}});
    expect(rows(c).map(r => r[0])).toEqual(['Yes', 'No', 'Abstain']);
    expect(hasText(c, 'Maybe')).toBe(false);
  });
});

describe('footer', () => {
  it('reports turnout when quorum was met', async () => {
    const {card: c} = await card(RESULT);
    expect(textsIn(c, 'vote-closed-c1')).toContain('3 of 5 members voted');
  });

  it('flags a missed quorum', async () => {
    const {card: c} = await card({...RESULT, quorumMet: false});
    expect(textsIn(c, 'vote-closed-c1')).toContain(
      '3 of 5 members voted — quorum not met',
    );
  });

  it('reports zero turnout', async () => {
    const {card: c} = await card({
      ...RESULT,
      counts: {},
      totalVotes: 0,
      totalEligible: 0,
      quorumMet: false,
    });
    expect(textsIn(c, 'vote-closed-c1')).toContain(
      '0 of 0 members voted — quorum not met',
    );
  });
});

describe('a closed vote without a result', () => {
  it('renders no card but still counts in "Past Votes"', async () => {
    mockState.votes = [
      closedVote({id: 'c1', result: undefined}),
      closedVote({id: 'c2'}),
    ];
    const tree = await render();
    expect(has(tree.root, 'vote-closed-c1')).toBe(false);
    expect(has(tree.root, 'vote-closed-c2')).toBe(true);
    expect(hasText(tree.root, 'Past Votes (2)')).toBe(true);
  });

  it('shows the section header alone when no closed vote has a result', async () => {
    mockState.votes = [closedVote({result: undefined})];
    const tree = await render();
    expect(hasText(tree.root, 'Past Votes (1)')).toBe(true);
    expect(has(tree.root, 'vote-closed-c1')).toBe(false);
  });
});
