import {
  calculateSobrietyTime,
  formatPhoneNumber,
  formatSobrietyDate,
  hasTerm,
  phoneDigits,
  smsUrl,
  telUrl,
  termText,
} from '../memberDetailRules';

describe('formatSobrietyDate', () => {
  it('formats an ISO date as "Month d, yyyy"', () => {
    expect(formatSobrietyDate('2000-03-05')).toBe('March 5, 2000');
  });

  it.each([undefined, ''])('says Not set for %p', value => {
    expect(formatSobrietyDate(value)).toBe('Not set');
  });

  it('echoes an unparseable value', () => {
    expect(formatSobrietyDate('not-a-date')).toBe('not-a-date');
  });
});

describe('calculateSobrietyTime', () => {
  const today = new Date(2026, 5, 15, 9, 30);
  const since = (days: number) => {
    const d = new Date(2026, 5, 15);
    d.setDate(d.getDate() - days);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [30, '1 month'],
    [31, '1 month, 1 day'],
    [365, '1 year, 5 days'],
    [395, '1 year, 1 month, 5 days'],
    [390, '1 year'],
    [730, '2 years, 10 days'],
  ])('describes %i days as "%s"', (days, expected) => {
    expect(calculateSobrietyTime(since(days), today)).toBe(expected);
  });

  it.each([undefined, ''])('is empty for %p', value => {
    expect(calculateSobrietyTime(value, today)).toBe('');
  });

  it('is empty for a future date', () => {
    expect(calculateSobrietyTime('2026-06-20', today)).toBe('');
  });

  it('says NaN days for an unparseable date', () => {
    expect(calculateSobrietyTime('not-a-date', today)).toBe('NaN days');
  });
});

describe('phone helpers', () => {
  it('strips everything but digits', () => {
    expect(phoneDigits('+1 (555) 555-0100')).toBe('15555550100');
  });

  it.each([
    ['5555550100', '(555) 555-0100'],
    ['555.555.0100', '(555) 555-0100'],
    ['+1 555 555 0100', '+1 555 555 0100'],
    ['555-0100', '555-0100'],
  ])('formats %p as %p', (raw, shown) => {
    expect(formatPhoneNumber(raw)).toBe(shown);
  });

  it.each([undefined, ''])('says Not available for %p', value => {
    expect(formatPhoneNumber(value)).toBe('Not available');
  });

  it('builds tel: and sms: links from the digits', () => {
    expect(telUrl('(555) 555-0100')).toBe('tel:5555550100');
    expect(smsUrl('(555) 555-0100', 'ios')).toBe('sms:5555550100');
    expect(smsUrl('(555) 555-0100', 'android')).toBe('sms:5555550100?body=');
    expect(smsUrl('(555) 555-0100', 'web')).toBe('sms:5555550100?body=');
  });
});

describe('service position term', () => {
  const start = new Date(2026, 0, 1);
  const end = new Date(2026, 11, 31);
  const local = (d: Date) => d.toLocaleDateString();

  it('has a term only with a start or end date', () => {
    expect(hasTerm({termStartDate: start})).toBe(true);
    expect(hasTerm({termEndDate: end})).toBe(true);
    expect(hasTerm({commitmentLength: 12})).toBe(false);
    expect(hasTerm({termStartDate: null, termEndDate: null})).toBe(false);
  });

  it('shows start - end, preferring the end date over the commitment', () => {
    expect(
      termText({termStartDate: start, termEndDate: end, commitmentLength: 6}),
    ).toBe(`${local(start)} - ${local(end)}`);
  });

  it('shows the commitment without an end date', () => {
    expect(termText({termStartDate: start, commitmentLength: 12})).toBe(
      `${local(start)} (12 months)`,
    );
  });

  it('shows only the start without an end or commitment', () => {
    expect(termText({termStartDate: start})).toBe(local(start));
    expect(termText({termStartDate: start, commitmentLength: 0})).toBe(
      local(start),
    );
  });

  it('says Started without a start date', () => {
    expect(termText({termEndDate: end})).toBe(`Started - ${local(end)}`);
  });

  it('accepts ISO strings as stored', () => {
    const iso = '2026-01-01T12:00:00.000Z';
    expect(termText({termStartDate: iso})).toBe(
      new Date(iso).toLocaleDateString(),
    );
  });
});
