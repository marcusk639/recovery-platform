/**
 * Tree queries, fixtures and clock helpers for the GroupSponsorsScreen
 * characterization suites. Imported through groupSponsorsHarness.
 */
import {StyleSheet} from 'react-native';
import {ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const styleOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

/** The host FlatList (VirtualizedList root) that lists the sponsors. */
export const sponsorList = (root: ReactTestInstance) =>
  root.findAll(
    n => n.props.testID === 'sponsors-list' && n.props.keyExtractor,
  )[0];

/** The nearest host ancestor `levels` host Views above a node. */
export function hostAncestor(node: ReactTestInstance, levels: number) {
  let current: ReactTestInstance | null = node;
  let left = levels;
  while (current && left > 0) {
    current = current.parent;
    if (current && typeof current.type === 'string') {
      left -= 1;
    }
  }
  if (!current) {
    throw new Error('no such ancestor');
  }
  return current;
}

/** A sponsor card, found from its name text (card > header > info > name). */
export function cardOf(root: ReactTestInstance, name: string) {
  const nodes = root.findAll(
    n =>
      n.type === 'Text' &&
      textOf(n) === name &&
      n.parent !== null &&
      styleOf(n).fontSize === 18 &&
      styleOf(n).marginBottom === 4,
  );
  if (nodes.length !== 1) {
    throw new Error(`expected one card named "${name}", got ${nodes.length}`);
  }
  return hostAncestor(nodes[0], 3);
}

/** Every sponsor card name, in list order. */
export const cardNames = (root: ReactTestInstance) =>
  root
    .findAll(
      n =>
        n.type === 'Text' &&
        styleOf(n).fontSize === 18 &&
        styleOf(n).marginBottom === 4,
    )
    .map(textOf);

export const userImages = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'UserImage');

export const icons = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon');

/** A group member doc: id is the member doc id `{groupId}_{userId}`. */
export const member = (
  userId: string,
  fields: Record<string, unknown> = {},
) => ({
  id: `g1_${userId}`,
  groupId: 'g1',
  userId,
  name: `Test Sponsor ${userId}`,
  joinedAt: new Date(0),
  sponsorSettings: {isAvailable: true},
  ...fields,
});

/** One entry of the getCrossGroupSponsors response. */
export const crossSponsor = (
  userId: string,
  groupId: string,
  fields: Record<string, unknown> = {},
) => ({
  userId,
  displayName: `Test Sponsor ${userId}`,
  isAvailable: true,
  groupId,
  groupName: `Test Group ${groupId}`,
  ...fields,
});

/** Pins Date.now (date-fns reads "now" through it). */
export const pinNow = (ms: number) =>
  jest.spyOn(Date, 'now').mockReturnValue(ms);

const zoneRestores: (() => void)[] = [];

/** Undoes useZone's Date swap (its spies go with jest.restoreAllMocks). */
export function restoreZone() {
  zoneRestores.splice(0).reverse().forEach(undo => undo());
}

type DateMethod = (this: Date, ...args: number[]) => number;
const proto = Date.prototype as unknown as Record<string, DateMethod>;

/**
 * Runs the device's local-time calls in `timeZone`. Jest's sandbox does not
 * pass process.env.TZ through, so every local getter and setter date-fns uses
 * is answered through Intl in that zone instead. Install it in beforeEach:
 * the harness restores all spies after each test.
 */
export function useZone(timeZone: string) {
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
  /** Local wall clock minus UTC, in ms, at instant t. */
  const offsetAt = (t: number) => {
    const p: Record<string, number> = {};
    fmt.formatToParts(new Date(t)).forEach(({type, value}) => {
      p[type] = Number(value);
    });
    const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return wall - Math.floor(t / 1000) * 1000;
  };
  const wallClock = (d: Date) => new Date(d.getTime() + offsetAt(d.getTime()));
  const pairs: [string, string][] = [
    ['FullYear', 'UTCFullYear'],
    ['Month', 'UTCMonth'],
    ['Date', 'UTCDate'],
    ['Hours', 'UTCHours'],
    ['Minutes', 'UTCMinutes'],
    ['Seconds', 'UTCSeconds'],
  ];
  const getUTC = (name: string) => proto[`get${name}`];
  const setUTC = (name: string) => proto[`set${name}`];
  [...pairs, ['Day', 'UTCDay'] as [string, string]].forEach(([local, utc]) => {
    const real = getUTC(utc);
    jest.spyOn(proto, `get${local}`).mockImplementation(function (this: Date) {
      return real.call(wallClock(this));
    });
  });
  pairs.forEach(([local, utc]) => {
    const real = setUTC(utc);
    jest
      .spyOn(proto, `set${local}`)
      .mockImplementation(function (this: Date, ...args: number[]) {
        const wall = wallClock(this);
        real.apply(wall, args);
        const w = wall.getTime();
        const t = w - offsetAt(w - offsetAt(w));
        this.setTime(t);
        return t;
      });
  });
  // Local-time construction: new Date(y, m, ...) and zone-less ISO date-times
  // ('2025-06-20T00:00') are read in the zone too. Date-only ISO stays UTC.
  const RealDate = Date;
  const LOCAL_ISO =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{3}))?)?$/;
  class ZonedDate extends RealDate {
    constructor(...args: unknown[]) {
      const iso =
        args.length === 1 && typeof args[0] === 'string'
          ? LOCAL_ISO.exec(args[0])
          : null;
      const parts: number[] | null =
        args.length >= 2
          ? (args as number[])
          : iso
          ? iso.slice(1).map(v => Number(v ?? 0))
          : null;
      super(...(parts ? [0] : (args as [number])));
      if (parts) {
        if (iso) {
          parts[1] -= 1;
        }
        this.setFullYear(parts[0], parts[1], parts[2] ?? 1);
        this.setHours(parts[3] ?? 0, parts[4] ?? 0, parts[5] ?? 0, parts[6] ?? 0);
      }
    }
  }
  // replaceProperty refuses functions, so the swap is undone by restoreZone,
  // which the harness runs after every test.
  global.Date = ZonedDate as unknown as DateConstructor;
  zoneRestores.push(() => {
    global.Date = RealDate;
  });
  jest
    .spyOn(proto, 'getTimezoneOffset')
    .mockImplementation(function (this: Date) {
      return -offsetAt(this.getTime()) / 60000;
    });
  (
    ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString'] as const
  ).forEach(name => {
    const real = Date.prototype[name];
    jest
      .spyOn(Date.prototype, name)
      .mockImplementation(function (
        this: Date,
        locales?: Intl.LocalesArgument,
        options?: Intl.DateTimeFormatOptions,
      ) {
        return real.call(this, locales, {timeZone, ...options});
      });
  });
}
