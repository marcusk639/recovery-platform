import {canPayByCard, sanitizeCardAmount} from '../groupDonationRules';

/**
 * Separators that are not "." in a card amount, typed or pasted. Reading a
 * decimal separator as a thousands separator charges 100x ("9٬99" as $999),
 * so a separator counts as grouping only before exactly three digits, and
 * an amount that is still ambiguous returns "" (Pay off) rather than a guess.
 * The ASCII cases already pinned live in groupDonationRules.test.ts.
 */
describe('sanitizeCardAmount — decimal separators other than "."', () => {
  it('reads a lone "٬" or "،" before at most two digits as the decimal point', () => {
    expect(sanitizeCardAmount('9٬99')).toBe('9.99');
    expect(sanitizeCardAmount('1٬50')).toBe('1.50');
    expect(sanitizeCardAmount('1٬5')).toBe('1.5');
    expect(sanitizeCardAmount('5،50')).toBe('5.50');
    expect(sanitizeCardAmount('٥،٥')).toBe('5.5');
  });

  it('reads "/" between Arabic or Persian digits, before at most two, as the decimal point', () => {
    expect(sanitizeCardAmount('۵/۵۰')).toBe('5.50');
    expect(sanitizeCardAmount('١٢/٥')).toBe('12.5');
    expect(sanitizeCardAmount('۵/')).toBe('5.');
  });
});

describe('sanitizeCardAmount — thousands separators', () => {
  it.each([
    ['1 000', '1000'],
    ['1 000', '1000'],
    ['1 000', '1000'],
    ['1 000', '1000'],
    ['1،000', '1000'],
    ['12 345,67', '12345.67'],
    ['$12.50 USD', '12.50'],
  ])(
    'groups thousands with a separator before exactly three digits: %p',
    (typed, value) => {
      expect(sanitizeCardAmount(typed)).toBe(value);
    },
  );

  // Charging a guess is worse than turning Pay off.
  it.each([
    '9 99',
    '9 99',
    '9 99',
    '9 99',
    '1,5,0',
    '1,0000',
    '1.234,56',
    '1 5',
    '1/2',
    '۵/۵۰۰',
    '1٬5٬0',
  ])('returns nothing for an ambiguous separator: %p', typed => {
    expect(sanitizeCardAmount(typed)).toBe('');
  });
});

describe('sanitizeCardAmount — typed one key at a time', () => {
  // "9 " must not become "9", or "9 99" typed key by key would arrive as
  // "999". The space waits, with Pay off, until the next digits decide it.
  it('keeps a trailing space after whole dollars so the next digits decide it', () => {
    expect(sanitizeCardAmount('9 ')).toBe('9 ');
    expect(sanitizeCardAmount('9 ')).toBe('9 ');
    expect(sanitizeCardAmount('9 9')).toBe('');
    expect(sanitizeCardAmount('1 000 ')).toBe('1000 ');
    expect(canPayByCard('9 ')).toBe(false);
  });

  it('drops a trailing space after the decimal point, where it cannot group', () => {
    expect(sanitizeCardAmount('12.50 ')).toBe('12.50');
    expect(sanitizeCardAmount('9,99 ')).toBe('9.99');
  });

  it('reads a typed "٬", "،" or Persian "/" as the decimal point straight away', () => {
    expect(sanitizeCardAmount('9٬')).toBe('9.');
    expect(sanitizeCardAmount('9،')).toBe('9.');
    expect(sanitizeCardAmount('۹/')).toBe('9.');
  });
});
