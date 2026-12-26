import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  render,
  report,
  setUp,
  styleOf,
  textNode,
  texts,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: every amount the summary and the category
// breakdowns show, and how it is formatted.
setUp();

const GREEN = '#4CAF50';
const RED = '#F44336';

async function renderReport(fields: Record<string, unknown>) {
  (TreasuryModel.generateReport as jest.Mock).mockResolvedValue(report(fields));
  return render();
}

/** The nearest host View around a node. */
function viewOf(node: ReactTestInstance) {
  let current = node.parent;
  while (current && current.type !== 'View') {
    current = current.parent;
  }
  return current!;
}

/** The value Text that follows a summary label. */
function valueAfter(root: ReactTestInstance, label: string) {
  const item = viewOf(textNode(root, label));
  return item.findAll(n => n.type === 'Text')[1];
}

const value = (root: ReactTestInstance, label: string) =>
  [valueAfter(root, label).props.children].flat().join('');

/** Texts between one section title and the next. */
function section(root: ReactTestInstance, title: string) {
  return viewOf(textNode(root, title))
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''))
    .slice(1);
}

describe('TreasuryReportScreen — summary', () => {
  it('shows each figure from the generated report', async () => {
    const root = await renderReport({});
    expect(value(root, 'Starting Balance')).toBe('$100.00');
    expect(value(root, 'Ending Balance')).toBe('$150.50');
    expect(value(root, 'Total Income')).toBe('+$75.25');
    expect(value(root, 'Total Expenses')).toBe('-$24.75');
    expect(value(root, 'Prudent Reserve')).toBe('$50.00');
    expect(value(root, 'Available Funds')).toBe('$100.50');
  });

  it('lays the summary out in order', async () => {
    const root = await renderReport({});
    const all = texts(root);
    const start = all.indexOf('Summary');
    expect(all.slice(start, start + 13)).toEqual([
      'Summary',
      'Starting Balance',
      '$100.00',
      'Ending Balance',
      '$150.50',
      'Total Income',
      '+$75.25',
      'Total Expenses',
      '-$24.75',
      'Prudent Reserve',
      '$50.00',
      'Available Funds',
      '$100.50',
    ]);
  });

  it('colours income green and expenses red', async () => {
    const root = await renderReport({});
    expect(styleOf(valueAfter(root, 'Total Income')).color).toBe(GREEN);
    expect(styleOf(valueAfter(root, 'Total Expenses')).color).toBe(RED);
  });

  it('shows all-zero figures as $0.00, with zero available funds green', async () => {
    const root = await renderReport({
      startingBalance: 0,
      endingBalance: 0,
      totalIncome: 0,
      totalExpenses: 0,
      prudentReserve: 0,
    });
    expect(value(root, 'Starting Balance')).toBe('$0.00');
    expect(value(root, 'Total Income')).toBe('+$0.00');
    expect(value(root, 'Total Expenses')).toBe('-$0.00');
    expect(value(root, 'Available Funds')).toBe('$0.00');
    expect(styleOf(valueAfter(root, 'Available Funds')).color).toBe(GREEN);
  });

  it('drops the sign of negative figures (absolute value) and turns available funds red', async () => {
    const root = await renderReport({
      startingBalance: -12.5,
      endingBalance: -3,
      prudentReserve: 47,
    });
    expect(value(root, 'Starting Balance')).toBe('$12.50');
    expect(value(root, 'Ending Balance')).toBe('$3.00');
    expect(value(root, 'Available Funds')).toBe('$50.00');
    expect(styleOf(valueAfter(root, 'Available Funds')).color).toBe(RED);
  });

  it('turns available funds red one cent below the reserve', async () => {
    const root = await renderReport({endingBalance: 49.99, prudentReserve: 50});
    expect(value(root, 'Available Funds')).toBe('$0.01');
    expect(styleOf(valueAfter(root, 'Available Funds')).color).toBe(RED);
  });

  it('keeps available funds green exactly at the reserve', async () => {
    const root = await renderReport({endingBalance: 50, prudentReserve: 50});
    expect(styleOf(valueAfter(root, 'Available Funds')).color).toBe(GREEN);
  });

  it('rounds with toFixed(2) and prints large values without separators', async () => {
    const root = await renderReport({
      startingBalance: 1.005,
      endingBalance: 1234567.891,
      totalIncome: 0.005,
      totalExpenses: 10.235,
      prudentReserve: 0.1 + 0.2,
    });
    expect(value(root, 'Starting Balance')).toBe('$1.00');
    expect(value(root, 'Ending Balance')).toBe('$1234567.89');
    expect(value(root, 'Total Income')).toBe('+$0.01');
    expect(value(root, 'Total Expenses')).toBe('-$10.23');
    expect(value(root, 'Prudent Reserve')).toBe('$0.30');
    expect(value(root, 'Available Funds')).toBe('$1234567.59');
  });
});

describe('TreasuryReportScreen — category breakdowns', () => {
  it('lists income and expense categories in report order', async () => {
    const root = await renderReport({});
    expect(section(root, 'Income Breakdown')).toEqual([
      '7th Tradition',
      '$60.25',
      'Literature Sales',
      '$15.00',
    ]);
    expect(section(root, 'Expense Breakdown')).toEqual([
      'Rent',
      '$20.00',
      'Coffee',
      '$4.75',
    ]);
  });

  it('colours category amounts by type', async () => {
    const root = await renderReport({});
    expect(styleOf(textNode(root, '$60.25')).color).toBe(GREEN);
    expect(styleOf(textNode(root, '$4.75')).color).toBe(RED);
  });

  it('hides zero and negative categories', async () => {
    const root = await renderReport({
      incomeByCategory: {A: 0, B: -5, C: 0.01},
      expensesByCategory: {D: 3, E: 0},
    });
    expect(section(root, 'Income Breakdown')).toEqual(['C', '$0.01']);
    expect(section(root, 'Expense Breakdown')).toEqual(['D', '$3.00']);
  });

  it('shows the empty text when every category is zero or less', async () => {
    const root = await renderReport({
      incomeByCategory: {A: 0},
      expensesByCategory: {B: -1},
    });
    expect(section(root, 'Income Breakdown')).toEqual([
      'No income this period',
    ]);
    expect(section(root, 'Expense Breakdown')).toEqual([
      'No expenses this period',
    ]);
  });

  it('shows the empty text for empty or missing category maps', async () => {
    const root = await renderReport({
      incomeByCategory: {},
      expensesByCategory: undefined,
    });
    expect(section(root, 'Income Breakdown')).toEqual([
      'No income this period',
    ]);
    expect(section(root, 'Expense Breakdown')).toEqual([
      'No expenses this period',
    ]);
  });

  it('rounds category amounts like the summary', async () => {
    const root = await renderReport({
      incomeByCategory: {A: 2.675, B: 1000000},
      expensesByCategory: {C: 1.005},
    });
    expect(section(root, 'Income Breakdown')).toEqual([
      'A',
      '$2.67',
      'B',
      '$1000000.00',
    ]);
    expect(section(root, 'Expense Breakdown')).toEqual(['C', '$1.00']);
  });
});
