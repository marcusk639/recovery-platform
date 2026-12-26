/**
 * Tree queries and the clock/zone shim for the MyRecoveryJourneyScreen
 * suites. Specs import these through myRecoveryJourneyHarness.
 */
import {StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

const RealDate = Date;
const DAY_PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second'];

/**
 * Pins "now" to `nowIso` and runs every local-time call the screen makes in
 * `timeZone`, whatever zone the host runs in. Jest's sandbox does not pass
 * process.env.TZ through, so the local readers, `setDate`, the locale
 * formatters and the multi-argument `new Date(y, m, d)` are shimmed instead.
 * Install it in beforeEach (or a test); undo it with restoreAllMocks plus
 * restoreClock.
 */
export function pinClock(nowIso: string, timeZone = 'UTC') {
  const nowMs = RealDate.parse(nowIso);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const partsOf = (ms: number) => {
    const p: Record<string, number> = {};
    fmt.formatToParts(new RealDate(ms)).forEach(x => {
      if (DAY_PARTS.includes(x.type)) {
        p[x.type] = Number(x.value);
      }
    });
    return p;
  };
  const offsetAt = (ms: number) => {
    const p = partsOf(ms);
    const wall = RealDate.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    return wall - Math.floor(ms / 1000) * 1000;
  };
  // Wall-clock fields in the zone -> epoch ms, as a device in that zone does.
  const fromWall = (fields: number[]) => {
    const [y, mo, d = 1, h = 0, mi = 0, s = 0, ms = 0] = fields;
    const guess = RealDate.UTC(y, mo, d, h, mi, s, ms);
    const first = offsetAt(guess);
    const second = offsetAt(guess - first);
    return guess - (first === second ? first : second);
  };

  class ZonedDate extends RealDate {
    constructor(...args: any[]) {
      if (args.length === 0) {
        super(nowMs);
      } else if (args.length === 1) {
        super(args[0]);
      } else {
        super(fromWall(args));
      }
    }
    static now() {
      return nowMs;
    }
    static [Symbol.hasInstance](value: unknown) {
      return value instanceof RealDate;
    }
  }
  globalThis.Date = ZonedDate as DateConstructor;

  const proto = RealDate.prototype;
  jest
    .spyOn(proto, 'getFullYear')
    .mockImplementation(function (this: Date) {
      return partsOf(this.getTime()).year;
    });
  jest.spyOn(proto, 'getMonth').mockImplementation(function (this: Date) {
    return partsOf(this.getTime()).month - 1;
  });
  jest.spyOn(proto, 'getDate').mockImplementation(function (this: Date) {
    return partsOf(this.getTime()).day;
  });
  jest.spyOn(proto, 'getHours').mockImplementation(function (this: Date) {
    return partsOf(this.getTime()).hour;
  });
  jest
    .spyOn(proto, 'setDate')
    .mockImplementation(function (this: Date, day: number) {
      const t = this.getTime();
      const p = partsOf(t);
      const ms = ((t % 1000) + 1000) % 1000;
      const next = [p.year, p.month - 1, day, p.hour, p.minute, p.second, ms];
      return this.setTime(fromWall(next));
    });
  (['toLocaleDateString', 'toLocaleString', 'toLocaleTimeString'] as const)
    .map(name => [name, proto[name]] as const)
    .forEach(([name, real]) => {
      jest
        .spyOn(proto, name)
        .mockImplementation(function (
          this: Date,
          locales?: Intl.LocalesArgument,
          options?: Intl.DateTimeFormatOptions,
        ) {
          return real.call(this, locales, {timeZone, ...options});
        });
    });
}

/** Puts the real Date constructor back. */
export function restoreClock() {
  globalThis.Date = RealDate;
}

/** All text under a node, nested Text included. */
export const deepText = (node: ReactTestInstance): string =>
  node.children
    .map(c => (typeof c === 'string' ? c : deepText(c)))
    .join('');

/** Every host Text's full text, outermost first. */
export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(deepText);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const styleOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) || {};

/** Host nodes of a mocked component type ('Icon', 'VictoryBar', ...). */
export const ofType = (root: ReactTestInstance, type: string) =>
  root.findAll(n => n.type === type);

export const iconNames = (root: ReactTestInstance) =>
  ofType(root, 'Icon').map(n => n.props.name);

export const textNode = (root: ReactTestInstance, text: string) => {
  const node = root.findAll(n => n.type === 'Text' && deepText(n) === text)[0];
  if (!node) {
    throw new Error(`no Text "${text}"`);
  }
  return node;
};

/** The nearest pressable ancestor (one with an onPress) of a node. */
export function pressableOf(node: ReactTestInstance): ReactTestInstance {
  let current: ReactTestInstance | null = node;
  while (current && typeof current.props.onPress !== 'function') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no pressable ancestor');
  }
  return current;
}

export async function press(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress();
    await flush();
  });
}

export const pressID = (root: ReactTestInstance, id: string) =>
  press(byTestID(root, id)[0]);

/** The 84 gratitude heatmap cells in render order (12 columns of 7). */
export const heatmapCells = (root: ReactTestInstance) =>
  root.findAll(
    n =>
      n.type === 'View' &&
      styleOf(n).width === 14 &&
      styleOf(n).height === 14 &&
      styleOf(n).borderRadius === 2,
  );

export const FILLED = '#4CAF50';

/** Indexes of the filled heatmap cells (0 = 83 days ago, 83 = today). */
export const filledCells = (root: ReactTestInstance) =>
  heatmapCells(root)
    .map((cell, i) => (styleOf(cell).backgroundColor === FILLED ? i : -1))
    .filter(i => i >= 0);

/** The seven milestone chips, as label and whether each is achieved. */
export const milestones = (root: ReactTestInstance) =>
  root
    .findAll(
      n =>
        n.type === 'View' &&
        styleOf(n).borderRadius === 16 &&
        styleOf(n).paddingHorizontal === 10,
    )
    .map(chip => ({
      label: texts(chip).join(''),
      done: styleOf(chip).backgroundColor === '#1976D2',
      check: iconNames(chip).includes('check'),
    }));

export const achieved = (root: ReactTestInstance) =>
  milestones(root)
    .filter(m => m.done)
    .map(m => m.label);
