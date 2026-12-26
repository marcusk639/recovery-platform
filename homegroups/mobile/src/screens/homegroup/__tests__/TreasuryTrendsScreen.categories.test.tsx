/**
 * TreasuryTrendsScreen "Where Did the Money Go?" card: the Expenses/Income
 * toggle, the pie data and legend (first ten categories, server percentages
 * shown verbatim), colours, and the empty state. Fake fixtures throughout.
 */
import {StyleSheet} from 'react-native';
import {
  answer,
  byTestID,
  calls,
  cat,
  hasText,
  pressID,
  render,
  result,
  setUp,
  textNode,
  victory,
} from '../../../__tests__/treasuryTrendsHarness';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();

const COLORS = [
  '#1976D2',
  '#4CAF50',
  '#F57C00',
  '#E91E63',
  '#9C27B0',
  '#00BCD4',
  '#FF5722',
  '#607D8B',
  '#FFC107',
  '#8BC34A',
];

const expenses = [
  cat('Rent (fake)', 300, 60),
  cat('Literature (fake)', 200, 40),
];
const income = [
  cat('Basket (fake)', 75.25, 33.333, 'income'),
  cat('Events (fake)', 150.5, 66.667, 'income'),
];

/** Each legend row as [category, percent, amount, dot colour]. */
function legend(root: ReactTestInstance) {
  return root
    .findAll(
      n =>
        n.type === 'View' &&
        StyleSheet.flatten(n.props.style)?.paddingVertical === 6 &&
        StyleSheet.flatten(n.props.style)?.borderTopColor === '#F5F5F5',
    )
    .map(row => {
      const [dot] = row.findAll(
        n =>
          n.type === 'View' && StyleSheet.flatten(n.props.style).width === 12,
      );
      const cells = row
        .findAll(n => n.type === 'Text')
        .map(t => [t.props.children].flat().join(''));
      return [...cells, StyleSheet.flatten(dot.props.style).backgroundColor];
    });
}

const pie = (root: ReactTestInstance) => victory(root, 'VictoryPie')[0];

describe('expense view (default)', () => {
  it('plots each expense category with its total and the server percentage label', async () => {
    answer(result({expenseCategories: expenses, incomeCategories: income}));
    const tree = await render();

    expect(pie(tree.root).props.data).toEqual([
      {x: 'Rent (fake)', y: 300, label: '60%'},
      {x: 'Literature (fake)', y: 200, label: '40%'},
    ]);
    expect(pie(tree.root).props.colorScale).toEqual(COLORS);
    expect(pie(tree.root).props.innerRadius).toBe(50);
    expect(pie(tree.root).props.width).toBe(220);
    expect(pie(tree.root).props.height).toBe(220);
  });

  it('lists each category with percent, amount and its colour dot', async () => {
    answer(result({expenseCategories: expenses}));
    const tree = await render();

    expect(legend(tree.root)).toEqual([
      ['Rent (fake)', '60%', '$300.00', COLORS[0]],
      ['Literature (fake)', '40%', '$200.00', COLORS[1]],
    ]);
  });

  it('highlights the Expenses toggle', async () => {
    const tree = await render();
    const bg = (id: string) =>
      StyleSheet.flatten(byTestID(tree.root, id)[0].props.style)
        .backgroundColor;

    expect(bg('pie-toggle-expense')).toBe('#FFFFFF');
    expect(bg('pie-toggle-income')).toBeUndefined();
    expect(
      StyleSheet.flatten(textNode(tree.root, 'Expenses').props.style).color,
    ).toBe('#212121');
  });
});

describe('income view', () => {
  it('switches the pie and legend to income without reloading', async () => {
    answer(result({expenseCategories: expenses, incomeCategories: income}));
    const tree = await render();
    await pressID(tree.root, 'pie-toggle-income');

    expect(calls()).toHaveLength(1);
    expect(pie(tree.root).props.data).toEqual([
      {x: 'Basket (fake)', y: 75.25, label: '33.333%'},
      {x: 'Events (fake)', y: 150.5, label: '66.667%'},
    ]);
    expect(legend(tree.root)).toEqual([
      ['Basket (fake)', '33.333%', '$75.25', COLORS[0]],
      ['Events (fake)', '66.667%', '$150.50', COLORS[1]],
    ]);
    expect(
      StyleSheet.flatten(
        byTestID(tree.root, 'pie-toggle-income')[0].props.style,
      ).backgroundColor,
    ).toBe('#FFFFFF');
  });

  it('switches back to expenses', async () => {
    answer(result({expenseCategories: expenses, incomeCategories: income}));
    const tree = await render();
    await pressID(tree.root, 'pie-toggle-income');
    await pressID(tree.root, 'pie-toggle-expense');

    expect(pie(tree.root).props.data[0].x).toBe('Rent (fake)');
  });

  it('shows the empty state when only expenses exist', async () => {
    answer(result({expenseCategories: expenses, incomeCategories: []}));
    const tree = await render();
    await pressID(tree.root, 'pie-toggle-income');

    expect(victory(tree.root, 'VictoryPie')).toHaveLength(0);
    expect(hasText(tree.root, 'No category data.')).toBe(true);
  });

  it('keeps the income view across a reload', async () => {
    answer(result({expenseCategories: expenses, incomeCategories: income}));
    const tree = await render();
    await pressID(tree.root, 'pie-toggle-income');
    await pressID(tree.root, 'treasury-gran-quarterly');

    expect(pie(tree.root).props.data[0].x).toBe('Basket (fake)');
  });
});

describe('many categories', () => {
  const twelve = Array.from({length: 12}, (_, i) =>
    cat(`Cat ${i + 1} (fake)`, 12 - i, i === 0 ? 0 : 8),
  );

  it('shows only the first ten, in server order', async () => {
    answer(result({expenseCategories: twelve}));
    const tree = await render();

    expect(pie(tree.root).props.data.map((d: any) => d.x)).toEqual(
      twelve.slice(0, 10).map(c => c.category),
    );
    const rows = legend(tree.root);
    expect(rows).toHaveLength(10);
    expect(rows.map(r => r[3])).toEqual(COLORS);
    expect(hasText(tree.root, 'Cat 11 (fake)')).toBe(false);
  });

  it('shows a zero percentage and a zero total as-is', async () => {
    answer(result({expenseCategories: [cat('Zero (fake)', 0, 0)]}));
    const tree = await render();

    expect(pie(tree.root).props.data).toEqual([
      {x: 'Zero (fake)', y: 0, label: '0%'},
    ]);
    expect(legend(tree.root)).toEqual([
      ['Zero (fake)', '0%', '$0.00', COLORS[0]],
    ]);
  });

  it('lets a long category name truncate to one line', async () => {
    answer(result({expenseCategories: expenses}));
    const tree = await render();

    expect(textNode(tree.root, 'Rent (fake)').props.numberOfLines).toBe(1);
  });
});
