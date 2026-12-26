/**
 * TreasuryTrendsScreen money display: the totals and current balance exactly
 * as getTreasuryTrends returns them (dollars, never recomputed on the device),
 * `$` + absolute value + toFixed(2) formatting, and the chart data.
 * All figures are fake fixtures.
 */
import {Dimensions} from 'react-native';
import {
  answer,
  hasText,
  period,
  render,
  result,
  setUp,
  texts,
  victory,
} from '../../../__tests__/treasuryTrendsHarness';

setUp();

const CHART_WIDTH = Dimensions.get('window').width - 48;

const withTotals = (income: number, expenses: number, balance = 0) =>
  result({
    trend: [period('Jan 2026', {runningBalance: balance})],
    totalIncomeAllPeriods: income,
    totalExpensesAllPeriods: expenses,
    currentBalance: balance,
  });

async function shown(income: number, expenses: number, balance = 0) {
  answer(withTotals(income, expenses, balance));
  const tree = await render();
  const all = texts(tree.root);
  const after = (label: string) => all[all.indexOf(label) + 1];
  return {
    income: all.find(t => t.startsWith('Total Income: '))!,
    expenses: all.find(t => t.startsWith('Total Expenses: '))!,
    balance: after('Current Balance'),
  };
}

describe('currency formatting', () => {
  it.each([
    [0, '$0.00'],
    [7, '$7.00'],
    [12.5, '$12.50'],
    [0.1 + 0.2, '$0.30'],
    [1999, '$1999.00'],
    [1234567.891, '$1234567.89'],
    [1.005, '$1.00'],
    [2.675, '$2.67'],
    [0.005, '$0.01'],
    [-0.004, '$0.00'],
  ])('shows %p as %s, with no thousands separator', async (amount, text) => {
    const s = await shown(amount, amount, amount);

    expect(s.income).toBe(`Total Income: ${text}`);
    expect(s.expenses).toBe(`Total Expenses: ${text}`);
    expect(s.balance).toBe(text);
  });

  it('drops the sign: a negative balance reads as positive', async () => {
    const s = await shown(10, 52.25, -42.25);

    expect(s.balance).toBe('$42.25');
    expect(texts((await render()).root).some(t => /-\$|\$-|\(\$/.test(t))).toBe(
      false,
    );
  });

  it('drops the sign on negative totals too', async () => {
    const s = await shown(-3.5, -8);

    expect(s.income).toBe('Total Income: $3.50');
    expect(s.expenses).toBe('Total Expenses: $8.00');
  });
});

describe('totals come from the callable, not from the periods', () => {
  it('shows the all-period totals even when the periods sum differently', async () => {
    answer(
      result({
        trend: [
          period('Jan 2026', {income: 10, expenses: 4}),
          period('Feb 2026', {income: 20, expenses: 6}),
        ],
        totalIncomeAllPeriods: 99.99,
        totalExpensesAllPeriods: 11.11,
      }),
    );
    const tree = await render();

    expect(hasText(tree.root, 'Total Income: $99.99')).toBe(true);
    expect(hasText(tree.root, 'Total Expenses: $11.11')).toBe(true);
  });

  it('shows currentBalance, not the last period running balance', async () => {
    answer(
      result({
        trend: [period('Jan 2026', {runningBalance: 70})],
        currentBalance: 64.5,
      }),
    );
    const all = texts((await render()).root);

    expect(all[all.indexOf('Current Balance') + 1]).toBe('$64.50');
  });
});

describe('income vs expenses chart', () => {
  const trend = [
    period('Nov 2026', {income: 120, expenses: 45.5, net: 74.5}),
    period('Dec 2026', {income: 0, expenses: 30, net: -30}),
  ];

  it('plots one income bar and one expense bar per period, in order', async () => {
    answer(result({trend}));
    const tree = await render();
    const [incomeBar, expenseBar] = victory(tree.root, 'VictoryBar');

    expect(incomeBar.props.data).toEqual([
      {x: 'Nov 2026', y: 120},
      {x: 'Dec 2026', y: 0},
    ]);
    expect(expenseBar.props.data).toEqual([
      {x: 'Nov 2026', y: 45.5},
      {x: 'Dec 2026', y: 30},
    ]);
    expect(incomeBar.props.style).toEqual({data: {fill: '#4CAF50', width: 10}});
    expect(expenseBar.props.style).toEqual({
      data: {fill: '#F44336', width: 10},
    });
    expect(victory(tree.root, 'VictoryGroup')[0].props.offset).toBe(12);
  });

  it('draws both charts at the screen width less 48, 200 high', async () => {
    answer(result({trend: [period('Jan 2026', {runningBalance: 1})]}));
    const tree = await render();
    const charts = victory(tree.root, 'VictoryChart');

    expect(charts).toHaveLength(2);
    charts.forEach(c => {
      expect(c.props.width).toBe(CHART_WIDTH);
      expect(c.props.height).toBe(200);
      expect(c.props.domainPadding).toEqual({x: 20});
      expect(c.props.theme).toEqual({name: 'material-theme'});
    });
  });

  it('labels the money axis with a $ prefix and the raw value', async () => {
    answer(result({trend: [period('Jan 2026', {runningBalance: 1})]}));
    const tree = await render();
    const money = victory(tree.root, 'VictoryAxis').filter(
      a => a.props.dependentAxis,
    );

    expect(money).toHaveLength(2);
    money.forEach(a => {
      expect(a.props.tickFormat(0)).toBe('$0');
      expect(a.props.tickFormat(1500)).toBe('$1500');
      expect(a.props.tickFormat(-25.5)).toBe('$-25.5');
    });
  });

  it('a single period still draws the chart and the legend', async () => {
    answer(
      result({
        trend: [period('Dec 2026', {income: 5, expenses: 2})],
        totalIncomeAllPeriods: 5,
        totalExpensesAllPeriods: 2,
      }),
    );
    const tree = await render();

    expect(victory(tree.root, 'VictoryBar')[0].props.data).toEqual([
      {x: 'Dec 2026', y: 5},
    ]);
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Income', 'Expenses', 'Total Income: $5.00']),
    );
    expect(hasText(tree.root, 'No transaction data yet.')).toBe(false);
  });
});

describe('running balance chart', () => {
  it('plots only the periods that carry a running balance', async () => {
    answer(
      result({
        trend: [
          period('Oct 2026'),
          period('Nov 2026', {runningBalance: 0}),
          period('Dec 2026', {runningBalance: -12.5}),
        ],
      }),
    );
    const tree = await render();

    expect(victory(tree.root, 'VictoryArea')[0].props.data).toEqual([
      {x: 'Nov 2026', y: 0},
      {x: 'Dec 2026', y: -12.5},
    ]);
  });

  it('keeps a null running balance as a null point', async () => {
    answer(result({trend: [period('Dec 2026', {runningBalance: null})]}));
    const tree = await render();

    expect(victory(tree.root, 'VictoryArea')[0].props.data).toEqual([
      {x: 'Dec 2026', y: null},
    ]);
    expect(hasText(tree.root, 'Current Balance')).toBe(true);
  });

  it('shows the empty state when no period has a running balance', async () => {
    answer(
      result({trend: [period('Dec 2026', {income: 3})], currentBalance: 9}),
    );
    const tree = await render();

    expect(victory(tree.root, 'VictoryArea')).toHaveLength(0);
    expect(hasText(tree.root, 'No balance data.')).toBe(true);
    expect(hasText(tree.root, 'Current Balance')).toBe(false);
    // The income chart still draws.
    expect(victory(tree.root, 'VictoryBar')).toHaveLength(2);
  });
});
