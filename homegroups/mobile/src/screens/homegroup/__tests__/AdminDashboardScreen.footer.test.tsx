import {
  COMPUTED_AT,
  has,
  metricsFixture,
  mockNavigate,
  mockRouteParams,
  press,
  render,
  resetState,
  setUp,
  textNode,
  texts,
  useZone,
} from '../../../__tests__/adminDashboardHarness';

// Characterization tests: the donations callout and the "Last updated"
// footer. The footer's time is local time, so it is pinned in three zones by
// shimming toLocaleTimeString (process.env.TZ has no effect inside a spec).
setUp();

const footer = (all: string[]) => all.find(t => t.startsWith('Last updated:'));
// en-US time formatting may use a narrow no-break space before AM/PM.
const time = (hhmm: string, ampm: string) =>
  new RegExp(`^Last updated: ${hhmm}\\s${ampm}$`);

describe('AdminDashboardScreen — donations callout', () => {
  it('shows its copy', async () => {
    const root = (await render()).root;
    const all = texts(root);
    const start = all.indexOf('Accept 7th Tradition Contributions');
    expect(all.slice(start, start + 3)).toEqual([
      'Accept 7th Tradition Contributions',
      "Members can contribute to your group's 7th Tradition fund directly through the app. Set up takes under 2 minutes.",
      'Set Up Donations →',
    ]);
  });

  it('opens GroupDonation with the group id and name', async () => {
    mockRouteParams.groupId = 'g9';
    mockRouteParams.groupName = 'Fake Group Nine';
    const root = (await render()).root;
    await press(textNode(root, 'Set Up Donations →'));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('GroupDonation', {
      groupId: 'g9',
      groupName: 'Fake Group Nine',
    });
  });

  it('comes before the metrics sections', async () => {
    const all = texts((await render()).root);
    expect(all.indexOf('Accept 7th Tradition Contributions')).toBeLessThan(
      all.indexOf('Activity'),
    );
  });

  it('is shown while reloading with metrics', async () => {
    resetState({loading: true});
    expect(has((await render()).root, 'donation-callout')).toBe(true);
  });

  it('does not navigate on render', async () => {
    await render();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('AdminDashboardScreen — last updated footer', () => {
  it.each([
    ['UTC', '11:30', 'PM'],
    ['Asia/Tokyo', '08:30', 'AM'],
    ['America/Chicago', '05:30', 'PM'],
  ])('shows the local time in %s', async (zone, hhmm, ampm) => {
    useZone(zone);
    const all = texts((await render()).root);
    expect(footer(all)).toMatch(time(hhmm, ampm));
  });

  it('pads single-digit hours to two digits', async () => {
    useZone('UTC');
    resetState({
      metrics: metricsFixture({computedAt: new Date(Date.UTC(2026, 5, 1, 9, 5))}),
    });
    expect(footer(texts((await render()).root))).toMatch(time('09:05', 'AM'));
  });

  it('shows 12 for midnight, not 00', async () => {
    useZone('America/Chicago');
    // 06:00 UTC on 2026-01-16 is midnight in Chicago (UTC-6 in January).
    resetState({
      metrics: metricsFixture({computedAt: new Date(Date.UTC(2026, 0, 16, 6))}),
    });
    expect(footer(texts((await render()).root))).toMatch(time('12:00', 'AM'));
  });

  it('formats with en-US hour and minute options', async () => {
    const spy = jest.spyOn(Date.prototype, 'toLocaleTimeString');
    await render();
    expect(spy).toHaveBeenCalledWith('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(spy.mock.contexts[0]).toBe(COMPUTED_AT);
  });

  it('shows a dash for an invalid date', async () => {
    resetState({metrics: metricsFixture({computedAt: new Date('nope')})});
    expect(footer(texts((await render()).root))).toBe('Last updated: —');
  });

  it('shows a dash when computedAt is not a Date', async () => {
    resetState({
      metrics: metricsFixture({computedAt: '2026-01-15T23:30:00.000Z'}),
    });
    expect(footer(texts((await render()).root))).toBe('Last updated: —');
  });

  it('shows a dash when computedAt is missing', async () => {
    resetState({metrics: metricsFixture({computedAt: undefined})});
    expect(footer(texts((await render()).root))).toBe('Last updated: —');
  });

  it('is the last text when metrics are shown', async () => {
    useZone('UTC');
    const all = texts((await render()).root);
    expect(all[all.length - 1]).toMatch(/^Last updated: /);
  });

  it('is not shown without metrics', async () => {
    resetState({metrics: null});
    expect(footer(texts((await render()).root))).toBeUndefined();
  });
});
