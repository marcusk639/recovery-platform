/**
 * Clock and time-zone pinning for the EditMeetingInstanceScreen suites.
 *
 * Jest's sandbox does not pass process.env.TZ through, so a spec cannot pick
 * the device zone. Instead every local-time read AND write a Date makes
 * (getters, setFullYear, setHours) is answered in `zone` through Intl, using
 * the same rules as the engine: an ambiguous wall time (DST fall-back) takes
 * the earlier instant, a skipped one (spring-forward gap) takes the offset in
 * force before the gap. moment formats through these getters too.
 */
const DAY = 86400000;
let zone = 'America/Chicago';

const formats = new Map<string, Intl.DateTimeFormat>();
function formatFor(timeZone: string) {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(timeZone, f);
  }
  return f;
}

const realGetTime = Date.prototype.getTime;
const realSetTime = Date.prototype.setTime;

/** The wall-clock time of instant `t` in the pinned zone, as a UTC epoch. */
function wallOf(t: number): number {
  const parts: Record<string, number> = {};
  for (const p of formatFor(zone).formatToParts(new Date(t))) {
    parts[p.type] = Number(p.value);
  }
  const w = new Date(0);
  w.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  w.setUTCHours(
    parts.hour,
    parts.minute,
    parts.second,
    ((t % 1000) + 1000) % 1000,
  );
  return realGetTime.call(w);
}

const offsetAt = (t: number) => wallOf(t) - t;

/** The instant whose wall-clock time in the pinned zone is `wall`. */
function instantOf(wall: number): number {
  const before = offsetAt(wall - DAY);
  const after = offsetAt(wall + DAY);
  const valid = [...new Set([before, after])]
    .map(o => wall - o)
    .filter(t => offsetAt(t) === wall - t);
  return valid.length ? Math.min(...valid) : wall - before;
}

function wallFields(wall: number) {
  const d = new Date(wall);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    date: d.getUTCDate(),
    day: d.getUTCDay(),
    hours: d.getUTCHours(),
    minutes: d.getUTCMinutes(),
    seconds: d.getUTCSeconds(),
    ms: d.getUTCMilliseconds(),
  };
}

function buildWall(f: ReturnType<typeof wallFields>): number {
  const w = new Date(0);
  w.setUTCFullYear(f.year, f.month, f.date);
  w.setUTCHours(f.hours, f.minutes, f.seconds, f.ms);
  return realGetTime.call(w);
}

type Field = keyof ReturnType<typeof wallFields>;
const GETTERS: [keyof Date, Field][] = [
  ['getFullYear', 'year'],
  ['getMonth', 'month'],
  ['getDate', 'date'],
  ['getDay', 'day'],
  ['getHours', 'hours'],
  ['getMinutes', 'minutes'],
  ['getSeconds', 'seconds'],
  ['getMilliseconds', 'ms'],
];

/** Installs the shims; call from beforeEach (restoreAllMocks removes them). */
export function installZoneShims() {
  for (const [method, field] of GETTERS) {
    jest
      .spyOn(Date.prototype, method as 'getHours')
      .mockImplementation(function (this: Date) {
        const t = realGetTime.call(this);
        return isNaN(t) ? NaN : wallFields(wallOf(t))[field];
      });
  }
  jest
    .spyOn(Date.prototype, 'getTimezoneOffset')
    .mockImplementation(function (this: Date) {
      const t = realGetTime.call(this);
      return isNaN(t) ? NaN : -offsetAt(t) / 60000;
    });
  jest
    .spyOn(Date.prototype, 'setFullYear')
    .mockImplementation(function (this: Date, ...args: number[]) {
      const t = realGetTime.call(this);
      const f = wallFields(isNaN(t) ? 0 : wallOf(t));
      [f.year, f.month, f.date] = [
        args[0],
        args.length > 1 ? args[1] : f.month,
        args.length > 2 ? args[2] : f.date,
      ];
      return realSetTime.call(this, instantOf(buildWall(f)));
    });
  jest
    .spyOn(Date.prototype, 'setHours')
    .mockImplementation(function (this: Date, ...args: number[]) {
      const t = realGetTime.call(this);
      if (isNaN(t)) {
        return NaN;
      }
      const f = wallFields(wallOf(t));
      [f.hours, f.minutes, f.seconds, f.ms] = [
        args[0],
        args.length > 1 ? args[1] : f.minutes,
        args.length > 2 ? args[2] : f.seconds,
        args.length > 3 ? args[3] : f.ms,
      ];
      return realSetTime.call(this, instantOf(buildWall(f)));
    });
}

/** Pins the device zone for the rest of the test. */
export function useZone(timeZone: string) {
  zone = timeZone;
}

/** The instant a device in the pinned zone shows as `local` (no offset). */
export function localDate(local: string): Date {
  const [datePart, timePart = '00:00'] = local.split('T');
  const [y, mo, d] = datePart.split('-').map(Number);
  const [h, mi, s = 0] = timePart.split(':').map(Number);
  return new Date(
    instantOf(
      buildWall({
        year: y,
        month: mo - 1,
        date: d,
        day: 0,
        hours: h,
        minutes: mi,
        seconds: s,
        ms: 0,
      }),
    ),
  );
}

/** Fakes only the clock (Date and Date.now); timers stay real. */
export function setNow(iso: string | Date) {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}
