/**
 * Tree queries, presses and clock/zone helpers for the TreasuryTrendsScreen
 * suites. Specs import these through treasuryTrendsHarness.
 */
import {Alert} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

/** Fakes only the clock (Date and Date.now); timers stay real. */
export function setNow(iso: string) {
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

type Wall = {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
};

/** The wall-clock fields of instant `ms` in `timeZone` (month 0-based). */
function wallOf(ms: number, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find(p => p.type === type)!.value);
  return {
    y: n('year'),
    mo: n('month') - 1,
    d: n('day'),
    h: n('hour'),
    mi: n('minute'),
    s: n('second'),
  };
}

const msPart = (ms: number) => ((ms % 1000) + 1000) % 1000;

function offsetAt(ms: number, timeZone: string) {
  const w = wallOf(ms, timeZone);
  return Date.UTC(w.y, w.mo, w.d, w.h, w.mi, w.s, msPart(ms)) - ms;
}

/** The instant whose wall clock in `timeZone` reads these (overflowing) fields. */
function fromWall(w: Wall, ms: number, timeZone: string) {
  const guess = Date.UTC(w.y, w.mo, w.d, w.h, w.mi, w.s, ms);
  const first = guess - offsetAt(guess, timeZone);
  return guess - offsetAt(first, timeZone);
}

/**
 * Runs the device's local-time calls in `timeZone`. Jest's sandbox does not
 * pass process.env.TZ through, so the local readers and writers the screen
 * uses are shimmed instead. Install in beforeEach (afterEach restores mocks).
 */
export function pinZone(timeZone: string) {
  const proto = Date.prototype;
  const realTime = proto.toLocaleTimeString;
  const realDate = proto.toLocaleDateString;
  jest
    .spyOn(proto, 'toLocaleTimeString')
    .mockImplementation(function (this: Date, locales, options) {
      return realTime.call(this, locales, {timeZone, ...options});
    });
  jest
    .spyOn(proto, 'toLocaleDateString')
    .mockImplementation(function (this: Date, locales, options) {
      return realDate.call(this, locales, {timeZone, ...options});
    });
  const wall = (d: Date) => wallOf(d.getTime(), timeZone);
  jest.spyOn(proto, 'getFullYear').mockImplementation(function (this: Date) {
    return wall(this).y;
  });
  jest.spyOn(proto, 'getMonth').mockImplementation(function (this: Date) {
    return wall(this).mo;
  });
  jest.spyOn(proto, 'getDate').mockImplementation(function (this: Date) {
    return wall(this).d;
  });
  jest.spyOn(proto, 'getHours').mockImplementation(function (this: Date) {
    return wall(this).h;
  });
  const write = (d: Date, change: Partial<Wall>, ms?: number) => {
    const t = fromWall(
      {...wall(d), ...change},
      ms ?? msPart(d.getTime()),
      timeZone,
    );
    d.setTime(t);
    return t;
  };
  jest
    .spyOn(proto, 'setMonth')
    .mockImplementation(function (this: Date, mo: number, d?: number) {
      return write(this, d === undefined ? {mo} : {mo, d});
    });
  jest
    .spyOn(proto, 'setDate')
    .mockImplementation(function (this: Date, d: number) {
      return write(this, {d});
    });
  jest
    .spyOn(proto, 'setHours')
    .mockImplementation(function (
      this: Date,
      h: number,
      mi?: number,
      s?: number,
      ms?: number,
    ) {
      const change: Partial<Wall> = {h};
      if (mi !== undefined) {
        change.mi = mi;
      }
      if (s !== undefined) {
        change.s = s;
      }
      return write(this, change, ms);
    });
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

/** Joins a Text's children; folds any Unicode space (ICU uses U+202F) to ' '. */
export const textOf = (node: ReactTestInstance): string =>
  [node.props.children]
    .flat(Infinity)
    .map(c =>
      c && typeof c === 'object' && 'props' in c ? textOf(c as any) : c,
    )
    .join('')
    .replace(/\s/g, ' ');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const textNode = (root: ReactTestInstance, text: string) => {
  const node = root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];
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

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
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

export const pressText = (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

/** The period stepper's chevron buttons (they carry no testID). */
export const stepper = (root: ReactTestInstance, dir: 'left' | 'right') =>
  root.find(
    n => (n.type as unknown) === 'Icon' && n.props.name === `chevron-${dir}`,
  );

export const pressStep = (root: ReactTestInstance, dir: 'left' | 'right') =>
  press(stepper(root, dir));

export const iconNames = (root: ReactTestInstance) =>
  root
    .findAll(n => (n.type as unknown) === 'Icon')
    .map(n => n.props.name as string);

export const alertCalls = () =>
  (Alert.alert as jest.Mock).mock.calls.map(c => [c[0], c[1]]);

/** Every host node of a stubbed Victory component, e.g. 'VictoryBar'. */
export const victory = (root: ReactTestInstance, name: string) =>
  root.findAll(n => (n.type as unknown) === name);
