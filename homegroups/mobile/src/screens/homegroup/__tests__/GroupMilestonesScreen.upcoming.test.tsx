import {
  asAdmin,
  asMember,
  doc,
  has,
  hasText,
  isOpen,
  mockRouteParams,
  pressID,
  render,
  rerender,
  seedMilestones,
  setNow,
  setUp,
  signIn,
  texts,
  textsIn,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

const NOW = '2026-06-15T12:00:00.000Z';
const row = (root: Awaited<ReturnType<typeof render>>, id = 'g1_uA') =>
  root.find(
    n =>
      n.props.testID === `upcoming-milestone-${id}` &&
      typeof n.props.onPress === 'function',
  );

/** The texts of one upcoming row, rendered with the clock at NOW. */
async function rowTexts(fields: Parameters<typeof doc>[0]) {
  setNow(NOW);
  seedMilestones({upcoming: [doc(fields)]});
  const root = await render();
  return textsIn(root, 'upcoming-milestone-g1_uA');
}

describe('GroupMilestonesScreen — upcoming rows', () => {
  it('shows the name and the next milestone, and no date line without a date', async () => {
    expect(await rowTexts({nextMilestoneDays: 90})).toEqual([
      'Test Member A',
      '90 Days',
    ]);
  });

  it('omits the milestone line when nextMilestoneDays is missing', async () => {
    expect(await rowTexts({nextMilestoneDays: undefined})).toEqual([
      'Test Member A',
    ]);
  });

  it('still labels a zero-day milestone', async () => {
    expect(await rowTexts({nextMilestoneDays: 0})).toEqual([
      'Test Member A',
      '0 Days',
    ]);
  });

  it.each([
    [29, '29 Days'],
    [30, '30 Days'],
    [364, '364 Days'],
    [365, '1 Year'],
    [366, '1 Year'],
    [729, '1 Year'],
    [730, '2 Years'],
    [731, '2 Years'],
    [1094, '2 Years'],
    [1095, '3 Years'],
    [1825, '5 Years'],
    [3650, '10 Years'],
  ])('labels %i days as "%s"', async (days, label) => {
    expect((await rowTexts({nextMilestoneDays: days}))[1]).toBe(label);
  });

  it('keeps the order the server sent', async () => {
    seedMilestones({
      upcoming: [
        doc({memberId: 'g1_uC', displayName: 'Test Member C'}),
        doc({memberId: 'g1_uA', displayName: 'Test Member A'}),
        doc({memberId: 'g1_uB', displayName: 'Test Member B'}),
      ],
    });
    const root = await render();
    const names = texts(root).filter(t => t.startsWith('Test Member'));
    expect(names).toEqual(['Test Member C', 'Test Member A', 'Test Member B']);
    expect(
      root
        .findAll(
          n =>
            typeof n.type === 'string' &&
            /^upcoming-milestone-/.test(n.props.testID ?? ''),
        )
        .map(n => n.props.testID),
    ).toEqual([
      'upcoming-milestone-g1_uC',
      'upcoming-milestone-g1_uA',
      'upcoming-milestone-g1_uB',
    ]);
  });
});

describe('GroupMilestonesScreen — days until the next milestone', () => {
  const when = async (nextMilestoneDate: string) =>
    (await rowTexts({nextMilestoneDate}))[2];

  it.each([
    ['the same instant', '2026-06-15T12:00:00.000Z', 'Today!'],
    ['11 hours ahead (rounds down)', '2026-06-15T23:00:00.000Z', 'Today!'],
    [
      'exactly half a day ahead (rounds up)',
      '2026-06-16T00:00:00.000Z',
      'In 1 day',
    ],
    ['the day after', '2026-06-16T12:00:00.000Z', 'In 1 day'],
    ['36 hours ahead', '2026-06-17T00:00:00.000Z', 'In 2 days'],
    ['two days ahead', '2026-06-17T12:00:00.000Z', 'In 2 days'],
    ['30 days ahead', '2026-07-15T12:00:00.000Z', 'In 30 days'],
    ['the day before (past)', '2026-06-14T12:00:00.000Z', 'Today!'],
    ['a year ago', '2025-06-15T12:00:00.000Z', 'Today!'],
  ])('shows %s as "%s"', async (_label, date, text) => {
    expect(await when(date)).toBe(text);
  });

  it('counts across a month end', async () => {
    setNow('2026-01-31T12:00:00.000Z');
    seedMilestones({
      upcoming: [doc({nextMilestoneDate: '2026-03-01T12:00:00.000Z'})],
    });
    const root = await render();
    expect(textsIn(root, 'upcoming-milestone-g1_uA')[2]).toBe('In 29 days');
  });

  it.each([
    [
      'a leap year',
      '2028-02-28T12:00:00.000Z',
      '2028-03-01T12:00:00.000Z',
      'In 2 days',
    ],
    [
      'a common year',
      '2027-02-28T12:00:00.000Z',
      '2027-03-01T12:00:00.000Z',
      'In 1 day',
    ],
    [
      'onto leap day',
      '2028-02-28T12:00:00.000Z',
      '2028-02-29T12:00:00.000Z',
      'In 1 day',
    ],
  ])('counts Feb 28 to the next date in %s', async (_l, now, date, text) => {
    setNow(now);
    seedMilestones({upcoming: [doc({nextMilestoneDate: date})]});
    const root = await render();
    expect(textsIn(root, 'upcoming-milestone-g1_uA')[2]).toBe(text);
  });

  it('counts whole days across a daylight-saving change', async () => {
    setNow('2026-03-07T12:00:00.000Z');
    seedMilestones({
      upcoming: [doc({nextMilestoneDate: '2026-03-09T11:00:00.000Z'})],
    });
    const root = await render();
    expect(textsIn(root, 'upcoming-milestone-g1_uA')[2]).toBe('In 2 days');
  });
});

describe('GroupMilestonesScreen — upcoming rows by role', () => {
  it('gives a member a disabled row with no Record chip', async () => {
    asMember();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    expect(row(root).props.disabled).toBe(true);
    expect(hasText(root, 'Record')).toBe(false);
    expect(has(root, 'milestones-fab')).toBe(false);
  });

  it('does nothing when a member’s row press gets through', async () => {
    asMember();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    row(root).props.onPress();
    await rerender();
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
  });

  it('gives an admin an enabled row with a Record chip per row', async () => {
    asAdmin();
    seedMilestones({
      upcoming: [doc(), doc({memberId: 'g1_uB', displayName: 'Test Member B'})],
    });
    const root = await render();
    expect(row(root).props.disabled).toBe(false);
    expect(row(root, 'g1_uB').props.disabled).toBe(false);
    expect(texts(root).filter(t => t === 'Record')).toHaveLength(2);
    expect(textsIn(root, 'upcoming-milestone-g1_uA')).toContain('Record');
  });

  it('opens the record modal when an admin presses a row', async () => {
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
    await pressID(root, 'upcoming-milestone-g1_uA');
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
  });

  it('drops admin rights when the route moves to a group they do not run', async () => {
    signIn(['g1']);
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    expect(row(root).props.disabled).toBe(false);
    mockRouteParams.groupId = 'g2';
    await rerender();
    expect(row(root).props.disabled).toBe(true);
    expect(has(root, 'milestones-fab')).toBe(false);
  });
});
