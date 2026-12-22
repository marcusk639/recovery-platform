import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {HandoffAlerts} from '../HandoffAlerts';
import {TreasuryActions, TreasuryLinks} from '../TreasuryActions';
import {TransactionsSection} from '../TransactionsSection';
import type {Transaction} from '../../../../types/domain/treasury';

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock(
  '../../../../components/subscription/FeatureTooltip',
  () =>
    ({children}: {children: React.ReactNode}) =>
      children,
);

const mount = (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};
const ids = (root: ReactTestInstance) =>
  root
    .findAll(n => typeof n.type === 'string' && Boolean(n.props.testID))
    .map(n => n.props.testID);
const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''));

describe('TreasuryLinks', () => {
  it('lists the manage links in order, and Trends only when asked', () => {
    const goTo = jest.fn();
    const root = mount(
      <TreasuryLinks canManage={true} showTrends={true} goTo={goTo} />,
    );
    expect(ids(root)).toEqual([
      'treasury-saved-reports-button',
      'treasury-manage-recurring-button',
      'treasury-year-end-summary-button',
      'treasury-trends-button',
    ]);
    expect(texts(root)).toEqual([
      'View Saved Reports',
      'Manage Recurring',
      'Year-End Summary',
      'Trends & Reports',
    ]);
    const trends = root.findAll(
      n => n.props.testID === 'treasury-trends-button',
    )[0];
    act(() => trends.props.onPress());
    expect(goTo).toHaveBeenCalledWith('TreasuryTrends');
  });

  it('renders nothing for a member without the trends flag', () => {
    const root = mount(
      <TreasuryLinks canManage={false} showTrends={false} goTo={jest.fn()} />,
    );
    expect(ids(root)).toEqual([]);
  });
});

describe('TreasuryActions', () => {
  it('keeps the empty row for a member', () => {
    const root = mount(
      <TreasuryActions
        canManage={false}
        onAddTransaction={jest.fn()}
        onGenerateReport={jest.fn()}
      />,
    );
    expect(root.findAll(n => n.type === 'View')).toHaveLength(1);
    expect(texts(root)).toEqual([]);
  });
});

describe('HandoffAlerts', () => {
  const handoff = {
    id: 'h1',
    previousTreasurerName: 'Pat',
    newTreasurerName: 'Sam',
  };

  it('renders nothing with no handoffs', () => {
    const root = mount(
      <HandoffAlerts
        pending={[]}
        accepted={[]}
        onReview={jest.fn()}
        onComplete={jest.fn()}
      />,
    );
    expect(texts(root)).toEqual([]);
  });

  it('passes the handoff id to the matching callback', () => {
    const onReview = jest.fn();
    const onComplete = jest.fn();
    const root = mount(
      <HandoffAlerts
        pending={[handoff]}
        accepted={[{...handoff, id: 'h2'}]}
        onReview={onReview}
        onComplete={onComplete}
      />,
    );
    const cards = root.findAll(
      n => typeof n.props.onPress === 'function' && n.props.style,
    );
    act(() => cards[0].props.onPress());
    act(() => cards[cards.length - 1].props.onPress());
    expect(onReview).toHaveBeenCalledWith('h1');
    expect(onComplete).toHaveBeenCalledWith('h2');
  });
});

describe('TransactionsSection', () => {
  const tx = {
    id: 't1',
    groupId: 'g1',
    type: 'expense',
    amount: 9.5,
    category: 'Rent',
    description: 'Hall',
    createdBy: 'u',
  } as Transaction;

  it('hands the pressed transaction to onPressItem', () => {
    const onPressItem = jest.fn();
    const root = mount(
      <TransactionsSection
        transactions={[tx]}
        canManage={true}
        onPressItem={onPressItem}
        onAdd={jest.fn()}
      />,
    );
    const row = root.findAll(n => n.props.testID === 'transaction-item-t1')[0];
    act(() => row.props.onPress());
    expect(onPressItem).toHaveBeenCalledWith(tx);
    expect(texts(root)).toContain('-$9.50');
  });
});
