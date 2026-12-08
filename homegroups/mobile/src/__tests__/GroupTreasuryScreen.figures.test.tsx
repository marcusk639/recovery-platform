import {StyleSheet} from 'react-native';
import {
  asAdmin,
  asTreasurer,
  byTestID,
  has,
  LAST_UPDATED,
  mockNavigate,
  mockState,
  press,
  render,
  resetState,
  setUp,
  textNode,
  texts,
  tx,
} from './groupTreasuryHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin every money figure exactly as the screen
// renders it today, including its quirks.
setUp();

const stats = (fields: Record<string, unknown>) => ({
  ...mockState.stats,
  ...fields,
});
const colorOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style).color;
const summaryTexts = async () => {
  const root = (await render()).root;
  return texts(byTestID(root, 'treasury-summary-section')[0]);
};

describe('GroupTreasuryScreen — summary figures', () => {
  it('renders labels and values in order with two decimals', async () => {
    expect(await summaryTexts()).toEqual([
      'Current Balance',
      '$100.00',
      'Prudent Reserve',
      '$200.00',
      'Monthly Income',
      '$50.00',
      'Monthly Expenses',
      '$30.00',
      `Last updated: ${LAST_UPDATED.toLocaleDateString()}`,
    ]);
  });

  it('uses no thousands separator and toFixed rounding', async () => {
    resetState({
      stats: stats({
        balance: 1234567.891,
        prudentReserve: 1.005,
        monthlyIncome: 0.1 + 0.2,
        monthlyExpenses: 2.5,
      }),
    });
    const values = (await summaryTexts()).filter(t => t.startsWith('$'));
    // 1.005 is stored just below 1.005, so toFixed rounds it down.
    expect(values).toEqual(['$1234567.89', '$1.00', '$0.30', '$2.50']);
  });

  it('puts a negative balance sign after the dollar sign', async () => {
    resetState({stats: stats({balance: -50, monthlyExpenses: -12.5})});
    const values = (await summaryTexts()).filter(t => t.startsWith('$'));
    expect(values).toEqual(['$-50.00', '$200.00', '$50.00', '$-12.50']);
  });

  it('colours income green and expenses red, the rest default', async () => {
    const root = (await render()).root;
    expect(colorOf(textNode(root, '$50.00'))).toBe('#4CAF50');
    expect(colorOf(textNode(root, '$30.00'))).toBe('#F44336');
    expect(colorOf(textNode(root, '$100.00'))).toBe('#212121');
    expect(colorOf(textNode(root, '$200.00'))).toBe('#212121');
  });
});

describe('GroupTreasuryScreen — transaction rows', () => {
  const rowTexts = async (fields: Record<string, unknown>) => {
    resetState({transactions: [tx(fields)]});
    const root = (await render()).root;
    return texts(byTestID(root, `transaction-item-${fields.id ?? 't1'}`)[0]);
  };

  it('renders date, signed amount, category and description', async () => {
    expect(await rowTexts({amount: 12.5})).toEqual([
      new Date(2026, 0, 10).toLocaleDateString(),
      '+$12.50',
      '7th Tradition',
      'Basket',
    ]);
  });

  it('signs by type, not by the stored sign of the amount', async () => {
    expect((await rowTexts({type: 'expense', amount: 7.25}))[1]).toBe('-$7.25');
    expect((await rowTexts({type: 'expense', amount: -7.25}))[1]).toBe(
      '-$7.25',
    );
    // An income stored negative still shows as a plus.
    expect((await rowTexts({type: 'income', amount: -3}))[1]).toBe('+$3.00');
  });

  it('treats any type other than income as an expense', async () => {
    expect((await rowTexts({type: 'refund', amount: 4}))[1]).toBe('-$4.00');
  });

  it('rounds the amount with toFixed and no thousands separator', async () => {
    expect((await rowTexts({amount: 2500.456}))[1]).toBe('+$2500.46');
    expect((await rowTexts({amount: 0}))[1]).toBe('+$0.00');
  });

  it('leaves the date blank when createdAt is missing', async () => {
    expect((await rowTexts({createdAt: undefined}))[0]).toBe('');
  });

  it('colours income green and expenses red', async () => {
    resetState({
      transactions: [
        tx({id: 'in', type: 'income', amount: 1}),
        tx({id: 'out', type: 'expense', amount: 2}),
      ],
    });
    const root = (await render()).root;
    expect(colorOf(textNode(root, '+$1.00'))).toBe('#4CAF50');
    expect(colorOf(textNode(root, '-$2.00'))).toBe('#F44336');
  });
});

describe('GroupTreasuryScreen — transaction list', () => {
  it('keeps the store order: no sorting or filtering on the screen', async () => {
    resetState({
      transactions: [
        tx({id: 'b', createdAt: new Date(2026, 0, 1)}),
        tx({id: 'c', createdAt: new Date(2026, 5, 1), groupId: 'other'}),
        tx({id: 'a', createdAt: new Date(2025, 0, 1)}),
      ],
    });
    const root = (await render()).root;
    const ids = root
      .findAll(
        n =>
          typeof n.type === 'string' &&
          /^transaction-item-/.test(n.props.testID ?? ''),
      )
      .map(n => n.props.testID);
    expect(ids).toEqual([
      'transaction-item-b',
      'transaction-item-c',
      'transaction-item-a',
    ]);
    expect(has(root, 'treasury-transactions-list')).toBe(true);
    expect(has(root, 'treasury-no-transactions')).toBe(false);
    expect(texts(root)).toContain('Recent Transactions');
  });
});

describe('GroupTreasuryScreen — empty state', () => {
  const emptyTexts = async () => {
    const root = (await render()).root;
    expect(has(root, 'treasury-transactions-list')).toBe(false);
    return {root, texts: texts(byTestID(root, 'treasury-no-transactions')[0])};
  };

  it('tells a member nothing has been recorded, with no add button', async () => {
    expect((await emptyTexts()).texts).toEqual([
      'No Transactions Yet',
      'No transactions have been recorded for this group yet.',
    ]);
  });

  it('invites an admin to add the first transaction', async () => {
    asAdmin();
    const {root, texts: shown} = await emptyTexts();
    expect(shown).toEqual([
      'No Transactions Yet',
      "Start tracking your group's finances by adding a new transaction.",
      'Add Transaction',
    ]);
    const empty = byTestID(root, 'treasury-no-transactions')[0];
    await press(textNode(empty, 'Add Transaction'));
    expect(mockNavigate.mock.calls).toEqual([
      ['AddTransaction', {groupId: 'g1', groupName: 'Test Group'}],
    ]);
  });

  it('gates the empty-state add button on the subscription too', async () => {
    asTreasurer({trial: {isInTrial: false, isActive: false, isExpired: true}});
    const {root} = await emptyTexts();
    const empty = byTestID(root, 'treasury-no-transactions')[0];
    await press(textNode(empty, 'Add Transaction'));
    expect(mockNavigate.mock.calls).toEqual([
      ['SubscriptionUpgrade', {groupId: 'g1', groupName: 'Test Group'}],
    ]);
  });
});
