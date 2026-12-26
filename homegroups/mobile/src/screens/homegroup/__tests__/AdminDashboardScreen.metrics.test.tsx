import {StyleSheet} from 'react-native';
import {ReactTestInstance} from 'react-test-renderer';
import {
  metricsFixture,
  render,
  resetState,
  sectionOf,
  setUp,
  textNode,
  texts,
} from '../../../__tests__/adminDashboardHarness';

// Characterization tests: pin every count and money figure exactly as the
// screen renders it today, including its quirks. All values are fake.
setUp();

async function sectionTexts(
  title: string,
  fields: Record<string, unknown> = {},
) {
  resetState({metrics: metricsFixture(fields)});
  const root = (await render()).root;
  return texts(sectionOf(root, title));
}
const colorOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style).color;
const iconOf = (section: ReactTestInstance) =>
  section.findAll(n => n.type === 'Icon')[0].props;

describe('AdminDashboardScreen — section order', () => {
  it('renders the sections in a fixed order', async () => {
    const root = (await render()).root;
    const titles = ['Activity', 'Members', 'Treasury', 'Meetings'];
    const all = texts(root);
    const positions = [...titles, 'Member Engagement'].map(t =>
      all.indexOf(t),
    );
    expect(positions.every(p => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('gives each section its icon', async () => {
    const root = (await render()).root;
    expect(iconOf(sectionOf(root, 'Activity'))).toMatchObject({
      name: 'chart-line',
      color: '#1976D2',
    });
    expect(iconOf(sectionOf(root, 'Members'))).toMatchObject({
      name: 'account-group',
      color: '#388E3C',
    });
    expect(iconOf(sectionOf(root, 'Treasury'))).toMatchObject({
      name: 'currency-usd',
      color: '#F57C00',
    });
    expect(iconOf(sectionOf(root, 'Meetings'))).toMatchObject({
      name: 'calendar-check',
      color: '#7B1FA2',
    });
    expect(iconOf(sectionOf(root, 'Member Engagement'))).toMatchObject({
      name: 'account-heart',
      color: '#E91E63',
    });
  });
});

describe('AdminDashboardScreen — activity', () => {
  it('shows message and announcement counts', async () => {
    expect(await sectionTexts('Activity')).toEqual([
      'Activity',
      '11',
      'Messages',
      '12',
      'Announcements',
    ]);
  });

  it('shows zero counts as 0', async () => {
    expect(
      await sectionTexts('Activity', {messageCount: 0, announcementCount: 0}),
    ).toEqual(['Activity', '0', 'Messages', '0', 'Announcements']);
  });
});

describe('AdminDashboardScreen — members', () => {
  it('shows totals, joined with + and left with -, and the rate', async () => {
    expect(await sectionTexts('Members')).toEqual([
      'Members',
      '13',
      'Total',
      '14',
      'Active',
      '+15',
      'Joined',
      '-16',
      'Left',
      'Engagement Rate',
      '18%',
    ]);
  });

  it('colours joined green and left red', async () => {
    const root = (await render()).root;
    expect(colorOf(textNode(root, '+15'))).toBe('#2E7D32');
    expect(colorOf(textNode(root, '-16'))).toBe('#C62828');
    expect(colorOf(textNode(root, '13'))).toBe('#212121');
  });

  it('keeps the signs on zero', async () => {
    const t = await sectionTexts('Members', {newMembers: 0, membersLeft: 0});
    expect(t).toContain('+0');
    expect(t).toContain('-0');
  });

  it('hides the rate row when the rate is undefined', async () => {
    const t = await sectionTexts('Members', {memberEngagementRate: undefined});
    expect(t).not.toContain('Engagement Rate');
    expect(t).toHaveLength(9);
  });

  it.each([
    [0, '0%'],
    [0.004, '0%'],
    [0.125, '13%'],
    [1, '100%'],
    [1.5, '150%'],
  ])('rounds a rate of %p to %p', async (rate, shown) => {
    const t = await sectionTexts('Members', {memberEngagementRate: rate});
    expect(t.slice(-2)).toEqual(['Engagement Rate', shown]);
  });

  it('shows a null rate as 0%', async () => {
    const t = await sectionTexts('Members', {memberEngagementRate: null});
    expect(t.slice(-2)).toEqual(['Engagement Rate', '0%']);
  });
});

describe('AdminDashboardScreen — treasury', () => {
  it('shows balance, income, expenses and transactions with two decimals', async () => {
    expect(await sectionTexts('Treasury')).toEqual([
      'Treasury',
      'Current Balance',
      '$123.40',
      '$56.75',
      'Income',
      '$7.00',
      'Expenses',
      'Transactions',
      '19',
    ]);
  });

  it('colours income green and expenses red', async () => {
    const root = (await render()).root;
    expect(colorOf(textNode(root, '$56.75'))).toBe('#2E7D32');
    expect(colorOf(textNode(root, '$7.00'))).toBe('#C62828');
    expect(colorOf(textNode(root, '$123.40'))).toBe('#E65100');
  });

  it('shows zero amounts as $0.00 and zero transactions as 0', async () => {
    const t = await sectionTexts('Treasury', {
      treasuryBalance: 0,
      periodIncome: 0,
      periodExpenses: 0,
      transactionCount: 0,
    });
    expect(t.filter(v => v === '$0.00')).toHaveLength(3);
    expect(t[t.length - 1]).toBe('0');
  });

  it('puts the minus after the dollar sign for a negative balance', async () => {
    const t = await sectionTexts('Treasury', {treasuryBalance: -5.5});
    expect(t[2]).toBe('$-5.50');
  });

  it('uses no thousands separator and toFixed rounding', async () => {
    const t = await sectionTexts('Treasury', {
      treasuryBalance: 1234567.891,
      periodIncome: 1.005,
      periodExpenses: 0.1 + 0.2,
    });
    // 1.005 is stored just below 1.005, so toFixed rounds it down.
    expect([t[2], t[3], t[5]]).toEqual(['$1234567.89', '$1.00', '$0.30']);
  });
});

describe('AdminDashboardScreen — meetings', () => {
  it('shows held, cancelled, average and total attendance', async () => {
    expect(await sectionTexts('Meetings')).toEqual([
      'Meetings',
      '21',
      'Held',
      '22',
      'Cancelled',
      'Avg Attendance',
      '23',
      'Total Attendance',
      '24',
    ]);
  });

  it('colours held green and cancelled red', async () => {
    const root = (await render()).root;
    expect(colorOf(textNode(root, '21'))).toBe('#2E7D32');
    expect(colorOf(textNode(root, '22'))).toBe('#C62828');
  });

  it('hides the average row when it is undefined', async () => {
    const t = await sectionTexts('Meetings', {averageAttendance: undefined});
    expect(t).not.toContain('Avg Attendance');
    expect(t.slice(-2)).toEqual(['Total Attendance', '24']);
  });

  it('shows an average of 0 as 0', async () => {
    expect(
      (await sectionTexts('Meetings', {averageAttendance: 0})).slice(5, 7),
    ).toEqual(['Avg Attendance', '0']);
  });

  it('shows a fractional average unrounded', async () => {
    expect(
      (await sectionTexts('Meetings', {averageAttendance: 7.25})).slice(5, 7),
    ).toEqual(['Avg Attendance', '7.25']);
  });

  it('shows zero meetings and attendance as 0', async () => {
    const t = await sectionTexts('Meetings', {
      meetingsHeld: 0,
      meetingsCancelled: 0,
      totalAttendance: 0,
    });
    expect([t[1], t[3], t[t.length - 1]]).toEqual(['0', '0', '0']);
  });
});
