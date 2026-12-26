import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  d,
  hasText,
  render,
  report,
  setUp,
  styleOf,
  textNode,
  texts,
  tx,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: the report's transaction list.
setUp();

async function renderTxs(transactions: Record<string, unknown>[]) {
  (TreasuryModel.generateReport as jest.Mock).mockResolvedValue(
    report({transactions}),
  );
  return render();
}

/** Texts from the transactions header up to the Share as PDF button. */
function txTexts(root: ReactTestInstance) {
  const all = texts(root);
  const start = all.findIndex(t => t.startsWith('Transactions ('));
  return all.slice(start, all.indexOf('Share as PDF'));
}

describe('TreasuryReportScreen — transactions', () => {
  it('shows the empty text and a zero count', async () => {
    const root = await renderTxs([]);
    expect(txTexts(root)).toEqual([
      'Transactions (0)',
      'No transactions during this period',
    ]);
  });

  it('shows date, category, description and signed amount per row', async () => {
    const root = await renderTxs([
      tx({id: 'a', amount: 12.5, createdAt: d(2026, 3, 2)}),
      tx({
        id: 'b',
        type: 'expense',
        amount: 30,
        category: 'Rent',
        description: 'March rent',
        createdAt: d(2026, 3, 31, 23, 59),
      }),
    ]);
    expect(txTexts(root)).toEqual([
      'Transactions (2)',
      'Mar 2',
      '7th Tradition',
      'Basket',
      '+$12.50',
      'Mar 31',
      'Rent',
      'March rent',
      '-$30.00',
    ]);
  });

  it('colours income rows green and expense rows red', async () => {
    const root = await renderTxs([
      tx({id: 'a', amount: 1}),
      tx({id: 'b', type: 'expense', amount: 2}),
    ]);
    expect(styleOf(textNode(root, '+$1.00')).color).toBe('#4CAF50');
    expect(styleOf(textNode(root, '-$2.00')).color).toBe('#F44336');
  });

  it('treats any non-income type as an expense', async () => {
    const root = await renderTxs([tx({type: 'transfer', amount: 4})]);
    expect(hasText(root, '-$4.00')).toBe(true);
    expect(styleOf(textNode(root, '-$4.00')).color).toBe('#F44336');
  });

  it('sorts rows oldest first without reordering the report', async () => {
    const transactions = [
      tx({id: 'late', description: 'late', createdAt: d(2026, 3, 20)}),
      tx({id: 'early', description: 'early', createdAt: d(2026, 3, 1)}),
      tx({id: 'mid', description: 'mid', createdAt: d(2026, 3, 9)}),
    ];
    const root = await renderTxs(transactions);
    expect(txTexts(root).filter(t => /^Mar /.test(t))).toEqual([
      'Mar 1',
      'Mar 9',
      'Mar 20',
    ]);
    expect(transactions.map(t => t.id)).toEqual(['late', 'early', 'mid']);
  });

  it('puts undated rows first and shows N/A', async () => {
    const root = await renderTxs([
      tx({id: 'a', description: 'dated', createdAt: d(2026, 3, 5)}),
      tx({id: 'b', description: 'undated', createdAt: undefined}),
    ]);
    expect(txTexts(root).slice(1, 4)).toEqual([
      'N/A',
      '7th Tradition',
      'undated',
    ]);
  });

  it('omits the description line when it is empty or missing', async () => {
    const root = await renderTxs([
      tx({id: 'a', description: '', amount: 1}),
      tx({id: 'b', description: undefined, amount: 2}),
    ]);
    expect(txTexts(root)).toEqual([
      'Transactions (2)',
      'Mar 10',
      '7th Tradition',
      '+$1.00',
      'Mar 10',
      '7th Tradition',
      '+$2.00',
    ]);
  });

  it('shows the description on one line', async () => {
    const root = await renderTxs([tx({description: 'A long note'})]);
    expect(textNode(root, 'A long note').props.numberOfLines).toBe(1);
  });

  it('formats row amounts by absolute value with two decimals', async () => {
    const root = await renderTxs([
      tx({id: 'a', amount: -7.125}),
      tx({id: 'b', amount: 0}),
      tx({id: 'c', type: 'expense', amount: 99999.999}),
    ]);
    const amounts = txTexts(root).filter(t => /\$/.test(t));
    expect(amounts).toEqual(['+$7.13', '+$0.00', '-$100000.00']);
  });

  it('renders rows that share or lack an id', async () => {
    const root = await renderTxs([
      tx({id: undefined, description: 'one'}),
      tx({id: undefined, description: 'two'}),
      tx({id: 'same', description: 'three'}),
    ]);
    expect(txTexts(root)[0]).toBe('Transactions (3)');
    expect(['one', 'two', 'three'].every(t => hasText(root, t))).toBe(true);
  });
});
