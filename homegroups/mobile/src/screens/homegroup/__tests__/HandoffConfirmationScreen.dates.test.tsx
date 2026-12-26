/**
 * HandoffConfirmationScreen: timeline and balance dates are shown in the
 * device's local time zone, not UTC.
 *
 * The spec simulates a device in America/Los_Angeles whatever zone the host
 * (or CI, which runs in UTC) is in: Date's local getters are replaced by ones
 * that read the wall clock in that zone through Intl. An instant early on a
 * UTC day then falls on the previous local day, so a UTC/local mix-up shows
 * the wrong date and time.
 */
import {
  render,
  setHandoff,
  setUp,
  texts,
} from '../../../__tests__/handoffConfirmationHarness';

const ZONE = 'America/Los_Angeles';
const zoneParts = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const wall = (d: Date) => {
  const p = Object.fromEntries(
    zoneParts.formatToParts(d).map(x => [x.type, x.value]),
  );
  return {
    year: Number(p.year),
    month: Number(p.month) - 1,
    day: Number(p.day),
    weekday: WEEKDAYS.indexOf(p.weekday),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
};
const LOCAL_GETTERS = {
  getFullYear: (d: Date) => wall(d).year,
  getMonth: (d: Date) => wall(d).month,
  getDate: (d: Date) => wall(d).day,
  getDay: (d: Date) => wall(d).weekday,
  getHours: (d: Date) => wall(d).hour,
  getMinutes: (d: Date) => wall(d).minute,
  getSeconds: (d: Date) => wall(d).second,
  getTimezoneOffset: (d: Date) => {
    const w = wall(d);
    const asUTC = Date.UTC(w.year, w.month, w.day, w.hour, w.minute, w.second);
    return Math.round((d.getTime() - d.getUTCMilliseconds() - asUTC) / 60000);
  },
};
setUp();

// setUp's afterEach restores these spies after every test.
beforeEach(() => {
  (Object.keys(LOCAL_GETTERS) as (keyof typeof LOCAL_GETTERS)[]).forEach(k => {
    const get = LOCAL_GETTERS[k];
    jest.spyOn(Date.prototype, k).mockImplementation(function (this: Date) {
      return get(this);
    });
  });
});

// 03:30 UTC on 15 Jan = 19:30 on 14 Jan in Los Angeles (UTC-8).
const CREATED = new Date(Date.UTC(2026, 0, 15, 3, 30));
// 07:45 UTC on 1 Mar = 23:45 on 28 Feb in Los Angeles.
const ACCEPTED = new Date(Date.UTC(2026, 2, 1, 7, 45));

const after = (all: string[], label: string) => all[all.indexOf(label) + 1];

it('simulates the non-UTC zone (guards the spec itself)', () => {
  expect(CREATED.getDate()).toBe(14);
  expect(CREATED.getHours()).toBe(19);
  expect(CREATED.getTimezoneOffset()).toBe(480);
  expect(ACCEPTED.getMonth()).toBe(1);
  expect(ACCEPTED.getDay()).toBe(6);
});

it('shows the initiated and accepted times in local time', async () => {
  setHandoff({createdAt: CREATED, acceptedAt: ACCEPTED});
  const tree = await render();

  const all = texts(tree.root);
  expect(after(all, 'Initiated')).toBe('Jan 14, 2026 7:30 PM');
  expect(after(all, 'Accepted')).toBe('Feb 28, 2026 11:45 PM');
});

it('shows the local initiation day under the balance at initiation', async () => {
  setHandoff({createdAt: CREATED, acceptedAt: ACCEPTED});
  const tree = await render();

  const all = texts(tree.root);
  expect(all[all.indexOf('At Initiation') + 2]).toBe('Jan 14');
});

it('accepts epoch-millisecond and ISO-string timestamps', async () => {
  setHandoff({
    createdAt: CREATED.getTime(),
    acceptedAt: ACCEPTED.toISOString(),
  });
  const tree = await render();

  const all = texts(tree.root);
  expect(after(all, 'Initiated')).toBe('Jan 14, 2026 7:30 PM');
  expect(after(all, 'Accepted')).toBe('Feb 28, 2026 11:45 PM');
});

it('formats midnight and noon in 12-hour time', async () => {
  // 07:00 and 19:00 UTC on 4 Jul = midnight and noon in Los Angeles (UTC-7).
  setHandoff({
    createdAt: new Date(Date.UTC(2026, 6, 4, 7, 0)),
    acceptedAt: new Date(Date.UTC(2026, 6, 4, 19, 0)),
  });
  const tree = await render();

  const all = texts(tree.root);
  expect(after(all, 'Initiated')).toBe('Jul 4, 2026 12:00 AM');
  expect(after(all, 'Accepted')).toBe('Jul 4, 2026 12:00 PM');
});

it('labels the current balance "Today" whatever the date', async () => {
  const tree = await render();

  const all = texts(tree.root);
  expect(all[all.indexOf('Current') + 2]).toBe('Today');
});
