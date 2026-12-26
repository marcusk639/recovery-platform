import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  fakeClock,
  hasText,
  mockRouteParams,
  pressIcon,
  render,
  report,
  savedReport,
  setUp,
  texts,
  tx,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: the report period and dates in a non-UTC zone.
//
// Setting process.env.TZ inside a Jest suite does not reach Node (the suite
// sees a copy of process.env), so the zone is faked: a Date subclass whose
// local-time methods run 8 hours behind UTC with no DST, whatever zone the
// machine is in. A UTC/local mix-up in the period, the month label or the
// dates shown fails here on any machine, CI's UTC included.
setUp();

const OFFSET_MIN = -8 * 60;

function installFixedZone() {
  // The fake-timer Date returns plain native Dates from its constructor, so
  // the subclass extends the native Date and only borrows the fake clock.
  const Fake = global.Date;
  const Native = new Fake().constructor as DateConstructor;
  const shift = OFFSET_MIN * 60000;
  const local = (t: number) => new Native(t + shift);
  const getters = [
    'FullYear',
    'Month',
    'Date',
    'Day',
    'Hours',
    'Minutes',
    'Seconds',
    'Milliseconds',
  ];
  const setters = [
    'FullYear',
    'Month',
    'Date',
    'Hours',
    'Minutes',
    'Seconds',
    'Milliseconds',
  ];
  class ZonedDate extends Native {
    constructor(...args: any[]) {
      if (args.length >= 2) {
        const [y, m, day = 1, h = 0, min = 0, s = 0, ms = 0] = args;
        super(Native.UTC(y, m, day, h, min, s, ms) - shift);
      } else if (args.length === 1) {
        super(args[0]);
      } else {
        super(Fake.now());
      }
    }
    static now() {
      return Fake.now();
    }
    getTimezoneOffset() {
      return -OFFSET_MIN;
    }
  }
  const proto = ZonedDate.prototype as any;
  getters.forEach(name => {
    proto[`get${name}`] = function (this: Date) {
      return (local(this.getTime()) as any)[`getUTC${name}`]();
    };
  });
  setters.forEach(name => {
    proto[`set${name}`] = function (this: Date, ...args: number[]) {
      const shifted = local(this.getTime()) as any;
      shifted[`setUTC${name}`](...args);
      return this.setTime(shifted.getTime() - shift);
    };
  });
  global.Date = ZonedDate as DateConstructor;
  return () => {
    global.Date = Fake;
  };
}

const generate = TreasuryModel.generateReport as jest.Mock;
// Feb 28 2026, 7:00 PM eight hours behind UTC; already March 1 in UTC.
const EVENING = '2026-03-01T03:00:00.000Z';
const at = (iso: string) => new Date(iso);

const monthLabel = (root: ReactTestInstance) =>
  texts(root).find(t => /^[A-Z][a-z]+ \d{4}$/.test(t));

describe('TreasuryReportScreen — non-UTC zone', () => {
  // Inside the describe so the zone is undone before the harness's
  // top-level afterEach restores real timers.
  let restoreZone: () => void;
  beforeEach(() => {
    fakeClock(new Date(EVENING));
    restoreZone = installFixedZone();
  });
  afterEach(() => restoreZone());

  it('runs 8 hours behind UTC', () => {
    const now = new Date();
    expect(now.toISOString()).toBe(EVENING);
    expect(now.getTimezoneOffset()).toBe(480);
    expect([now.getMonth(), now.getDate(), now.getHours()]).toEqual([
      1, 28, 19,
    ]);
    expect(new Date(2026, 1, 1).toISOString()).toBe('2026-02-01T08:00:00.000Z');
  });

  it('reports the local month, bounded by local midnights', async () => {
    const root = await render();
    expect(monthLabel(root)).toBe('February 2026');
    expect(generate.mock.calls).toEqual([
      ['g1', at('2026-02-01T08:00:00.000Z'), at('2026-03-01T07:59:59.999Z')],
    ]);
  });

  it('keeps next disabled for the local current month', async () => {
    const root = await render();
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('January 2026');
    expect(generate.mock.calls[1]).toEqual([
      'g1',
      at('2026-01-01T08:00:00.000Z'),
      at('2026-02-01T07:59:59.999Z'),
    ]);
    await pressIcon(root, 'chevron-right');
    expect(monthLabel(root)).toBe('February 2026');
  });

  it('shows row dates and the footer in local time', async () => {
    generate.mockResolvedValue(
      report({
        transactions: [tx({createdAt: at('2026-03-01T05:00:00.000Z')})],
      }),
    );
    const root = await render();
    expect(texts(root)).toContain('Feb 28');
    expect(hasText(root, 'Report generated: Feb 28, 2026 7:00 PM')).toBe(true);
  });

  it('labels a saved report by its local start month and saved date', async () => {
    mockRouteParams.savedReportId = 'saved-1';
    const saved = savedReport({
      startDate: at('2026-02-01T08:00:00.000Z'),
      createdAt: at('2026-02-01T06:00:00.000Z'),
    });
    (TreasuryModel.getSavedReports as jest.Mock).mockResolvedValue([saved]);
    const root = await render();
    expect(monthLabel(root)).toBe('February 2026');
    expect(hasText(root, 'Viewing saved report from Jan 31, 2026')).toBe(true);
  });
});
