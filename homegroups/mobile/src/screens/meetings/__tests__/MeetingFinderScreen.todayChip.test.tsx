/**
 * The "Today" day chip filters by the device's local weekday, read once when
 * the screen module loads. This suite runs in America/Chicago at a moment that
 * is Sunday evening there and already Monday in UTC, so a UTC/local mix-up
 * picks the wrong day. Jest's sandbox ignores process.env.TZ, so getDay(), the
 * only local-time call the chip makes, is answered in Chicago while the screen
 * module loads.
 */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const chicagoWeekday = (d: Date) =>
  WEEKDAYS.indexOf(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      weekday: 'short',
    }).format(d),
  );

// 2026-12-28T03:00:00Z is Sunday 2026-12-27, 21:00 in Chicago.
const NOW = Date.UTC(2026, 11, 28, 3, 0, 0);
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) {
      super(NOW);
    } else {
      super(...(args as [number]));
    }
  }
  static now() {
    return NOW;
  }
}
const realGetDay = RealDate.prototype.getDay;
RealDate.prototype.getDay = function (this: Date) {
  return chicagoWeekday(this);
};
global.Date = FixedDate as DateConstructor;
// Loaded after Date is fixed: the screen reads today's weekday at import.
const h: typeof import('../../../__tests__/meetingFinderHarness') = require('../../../__tests__/meetingFinderHarness');
global.Date = RealDate;
RealDate.prototype.getDay = realGetDay;

h.setUp();
beforeEach(() => h.setOS('ios'));

describe('MeetingFinderScreen Today chip (America/Chicago)', () => {
  it('runs in a zone where the fixed moment is Sunday', () => {
    const moment = new RealDate(NOW);
    expect(chicagoWeekday(moment)).toBe(0);
    expect(moment.getUTCDay()).toBe(1);
  });

  it('filters by the local weekday, not the UTC one', async () => {
    const root = await h.render();
    await h.press(root, 'day-chip-Today');
    expect(h.filters().at(-1)?.day).toBe('sunday');
  });

  it('marks both Today and the matching weekday chip active', async () => {
    const root = await h.render();
    await h.press(root, 'day-chip-Today');
    expect(h.flatStyle(root, 'day-chip-Today')).toMatchObject({
      borderColor: '#2196F3',
    });
    expect(h.flatStyle(root, 'day-chip-Sun')).toMatchObject({
      borderColor: '#2196F3',
    });
    expect(h.flatStyle(root, 'day-chip-Mon')).toMatchObject({
      borderColor: '#E0E0E0',
    });
  });

  it('clears the day when the matching weekday chip is pressed after Today', async () => {
    const root = await h.render();
    await h.press(root, 'day-chip-Today');
    await h.press(root, 'day-chip-Sun');
    expect(h.filters().at(-1)?.day).toBeNull();
  });

  it('fetches a picked place with the local weekday for Today', async () => {
    const root = await h.render();
    await h.press(root, 'day-chip-Today');
    await h.press(root, 'meeting-finder-location-chip');
    await h.pickPlace();
    expect(h.fetches().at(-1)?.filters).toEqual({
      day: 'sunday',
      type: undefined,
    });
  });
});
