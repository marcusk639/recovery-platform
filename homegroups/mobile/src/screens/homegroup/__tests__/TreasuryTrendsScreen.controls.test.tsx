/**
 * TreasuryTrendsScreen: the Monthly/Quarterly toggle and the "Last N" period
 * stepper (3 to 12), and the getTreasuryTrends reload each one triggers.
 */
import {StyleSheet} from 'react-native';
import {
  byTestID,
  calls,
  hasText,
  mockCallable,
  pressID,
  pressStep,
  render,
  setUp,
  textNode,
} from '../../../__tests__/treasuryTrendsHarness';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();

const ORANGE = '#F57C00';
const bg = (root: ReactTestInstance, id: string) =>
  StyleSheet.flatten(byTestID(root, id)[0].props.style).backgroundColor;
const labelColor = (root: ReactTestInstance, label: string) =>
  StyleSheet.flatten(textNode(root, label).props.style).color;
const lastData = () => calls()[calls().length - 1].data;

describe('granularity toggle', () => {
  it('starts on Monthly, highlighted', async () => {
    const tree = await render();

    expect(bg(tree.root, 'treasury-gran-monthly')).toBe(ORANGE);
    expect(bg(tree.root, 'treasury-gran-quarterly')).toBe('#F5F5F5');
    expect(labelColor(tree.root, 'Monthly')).toBe('#FFFFFF');
    expect(labelColor(tree.root, 'Quarterly')).toBe('#757575');
  });

  it('Quarterly reloads with the current period count and moves the highlight', async () => {
    const tree = await render();
    await pressID(tree.root, 'treasury-gran-quarterly');

    expect(calls()).toHaveLength(2);
    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'quarterly',
      periods: 6,
    });
    expect(bg(tree.root, 'treasury-gran-quarterly')).toBe(ORANGE);
    expect(bg(tree.root, 'treasury-gran-monthly')).toBe('#F5F5F5');
    expect(hasText(tree.root, 'Last 6')).toBe(true);
  });

  it('pressing the already-selected granularity still reloads', async () => {
    const tree = await render();
    await pressID(tree.root, 'treasury-gran-monthly');

    expect(calls().map(c => c.data)).toEqual([
      {groupId: 'g1', granularity: 'monthly', periods: 6},
      {groupId: 'g1', granularity: 'monthly', periods: 6},
    ]);
  });

  it('Monthly after Quarterly reloads monthly', async () => {
    const tree = await render();
    await pressID(tree.root, 'treasury-gran-quarterly');
    await pressID(tree.root, 'treasury-gran-monthly');

    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'monthly',
      periods: 6,
    });
  });
});

describe('period stepper', () => {
  it('right adds one period and reloads with it', async () => {
    const tree = await render();
    await pressStep(tree.root, 'right');

    expect(hasText(tree.root, 'Last 7')).toBe(true);
    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'monthly',
      periods: 7,
    });
  });

  it('left removes one period and reloads with it', async () => {
    const tree = await render();
    await pressStep(tree.root, 'left');

    expect(hasText(tree.root, 'Last 5')).toBe(true);
    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'monthly',
      periods: 5,
    });
  });

  it('stops at 3: a further left press neither changes nor reloads', async () => {
    const tree = await render();
    await pressStep(tree.root, 'left');
    await pressStep(tree.root, 'left');
    await pressStep(tree.root, 'left');
    expect(hasText(tree.root, 'Last 3')).toBe(true);
    expect(calls().map(c => c.data.periods)).toEqual([6, 5, 4, 3]);

    await pressStep(tree.root, 'left');

    expect(hasText(tree.root, 'Last 3')).toBe(true);
    expect(mockCallable).toHaveBeenCalledTimes(4);
  });

  it('stops at 12: a further right press neither changes nor reloads', async () => {
    const tree = await render();
    for (let i = 0; i < 6; i++) {
      await pressStep(tree.root, 'right');
    }
    expect(hasText(tree.root, 'Last 12')).toBe(true);
    expect(calls().map(c => c.data.periods)).toEqual([6, 7, 8, 9, 10, 11, 12]);

    await pressStep(tree.root, 'right');

    expect(hasText(tree.root, 'Last 12')).toBe(true);
    expect(mockCallable).toHaveBeenCalledTimes(7);
  });

  it('keeps the chosen granularity when stepping', async () => {
    const tree = await render();
    await pressID(tree.root, 'treasury-gran-quarterly');
    await pressStep(tree.root, 'left');

    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'quarterly',
      periods: 5,
    });
  });

  it('keeps the chosen period count when switching granularity', async () => {
    const tree = await render();
    await pressStep(tree.root, 'right');
    await pressStep(tree.root, 'right');
    await pressID(tree.root, 'treasury-gran-quarterly');

    expect(lastData()).toEqual({
      groupId: 'g1',
      granularity: 'quarterly',
      periods: 8,
    });
  });

  it('uses the route group id on every reload', async () => {
    const tree = await render();
    await pressStep(tree.root, 'right');
    await pressID(tree.root, 'treasury-gran-quarterly');

    expect(calls().every(c => c.data.groupId === 'g1')).toBe(true);
    expect(calls().every(c => c.name === 'getTreasuryTrends')).toBe(true);
  });
});
