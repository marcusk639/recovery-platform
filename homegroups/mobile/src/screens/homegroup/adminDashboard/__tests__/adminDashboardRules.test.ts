import {
  PERIOD_LABELS,
  formatComputedAt,
  formatCurrency,
  formatPercent,
  loadErrorMessage,
} from '../adminDashboardRules';

// Unit tests for the dashboard's pure formatting rules. Values are fake.

/** Runs toLocaleTimeString in `timeZone` (process.env.TZ has no effect). */
function useZone(timeZone: string) {
  const real = Date.prototype.toLocaleTimeString;
  jest
    .spyOn(Date.prototype, 'toLocaleTimeString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return real.call(this, locales, {timeZone, ...options});
    });
}

afterEach(() => jest.restoreAllMocks());

describe('PERIOD_LABELS', () => {
  it('lists week, month and all time in that order', () => {
    expect(Object.entries(PERIOD_LABELS)).toEqual([
      ['week', 'This Week'],
      ['month', 'This Month'],
      ['all_time', 'All Time'],
    ]);
  });
});

describe('formatCurrency', () => {
  it.each([
    [0, '$0.00'],
    [7, '$7.00'],
    [123.4, '$123.40'],
    [1234567.891, '$1234567.89'],
    [1.005, '$1.00'],
    [0.1 + 0.2, '$0.30'],
    [-5.5, '$-5.50'],
  ])('formats %p as %p', (amount, shown) => {
    expect(formatCurrency(amount)).toBe(shown);
  });
});

describe('formatPercent', () => {
  it.each([
    [0, '0%'],
    [0.004, '0%'],
    [0.125, '13%'],
    [0.175, '18%'],
    [1, '100%'],
    [1.5, '150%'],
    [-0.2, '-20%'],
  ])('formats %p as %p', (rate, shown) => {
    expect(formatPercent(rate)).toBe(shown);
  });
});

describe('loadErrorMessage', () => {
  it('uses an Error message', () => {
    expect(loadErrorMessage(new Error('Fake error message'))).toBe(
      'Fake error message',
    );
  });

  it('uses a string as is, even an empty one', () => {
    expect(loadErrorMessage('Fake rejected string')).toBe(
      'Fake rejected string',
    );
    expect(loadErrorMessage('')).toBe('');
  });

  it.each([[undefined], [null], [{message: 'not an Error'}], [42]])(
    'falls back to the default for %p',
    value => {
      expect(loadErrorMessage(value)).toBe(
        'Failed to load dashboard metrics.',
      );
    },
  );
});

describe('formatComputedAt', () => {
  const at = new Date(Date.UTC(2026, 0, 15, 23, 30));

  it.each([
    ['UTC', /^11:30\sPM$/],
    ['Asia/Tokyo', /^08:30\sAM$/],
    ['America/Chicago', /^05:30\sPM$/],
  ])('shows local time in %s', (zone, shown) => {
    useZone(zone);
    expect(formatComputedAt(at)).toMatch(shown);
  });

  it('asks for en-US two-digit hour and minute', () => {
    const spy = jest.spyOn(Date.prototype, 'toLocaleTimeString');
    formatComputedAt(at);
    expect(spy).toHaveBeenCalledWith('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  });

  it.each([
    [new Date('nope')],
    ['2026-01-15T23:30:00.000Z'],
    [undefined],
    [null],
    [at.getTime()],
  ])('shows a dash for %p', value => {
    expect(formatComputedAt(value)).toBe('—');
  });
});
