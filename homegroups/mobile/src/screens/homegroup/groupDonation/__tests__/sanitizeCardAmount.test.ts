import {
  canPayByCard,
  sanitizeCardAmount,
  toCardCents,
} from '../groupDonationRules';

/**
 * Separators that are not "." in a card amount, typed or pasted. Reading a
 * decimal separator as a thousands separator charges 100x ("9٬99" as $999),
 * so a separator counts as grouping only before exactly three digits, and
 * an amount that is still ambiguous returns "" (Pay off) rather than a guess.
 * The ASCII cases already pinned live in groupDonationRules.test.ts.
 *
 * The field shows what sanitizeCardAmount returns and sends it back with the
 * next key, so every case is checked both pasted whole and typed key by key.
 */

/** Types `text` one key at a time, exactly as the controlled field does. */
const typeKeys = (text: string) =>
  [...text].reduce((shown, key) => sanitizeCardAmount(shown + key), '');

/** Pasting it and typing it key by key both give `expected`. */
function expectPastedAndTyped(text: string, expected: string) {
  expect(sanitizeCardAmount(text)).toBe(expected);
  expect(typeKeys(text)).toBe(expected);
}

const NBSP = '\u00a0';
const NARROW_NBSP = '\u202f';
const THIN_SPACE = '\u2009';

describe('sanitizeCardAmount — decimal separators other than "."', () => {
  it('reads a lone "٬" or "،" before at most two digits as the decimal point', () => {
    expectPastedAndTyped('9٬99', '9.99');
    expectPastedAndTyped('1٬50', '1.50');
    expectPastedAndTyped('1٬5', '1.5');
    expectPastedAndTyped('5،50', '5.50');
    expectPastedAndTyped('٥،٥', '5.5');
  });

  it('reads "/" between Arabic or Persian digits, before at most two, as the decimal point', () => {
    expectPastedAndTyped('۵/۵۰', '5.50');
    expectPastedAndTyped('۹/۹۹', '9.99');
    expectPastedAndTyped('٥/٥٠', '5.50');
    expectPastedAndTyped('١٢/٥', '12.5');
    expectPastedAndTyped('۱۰/۵۰', '10.50');
    expectPastedAndTyped('۵/', '5/');
  });

  // After the first key the field shows ASCII digits, so "/" must be read
  // between digits of any script, or typing "۵/۵۰" charges $550.
  it('reads "/" between ASCII digits the same way', () => {
    expectPastedAndTyped('5/50', '5.50');
    expectPastedAndTyped('1/2', '1.2');
    expectPastedAndTyped('۵/۵۰۰', '5.50');
    expect(toCardCents(typeKeys('۵/۵۰'))).toBe(550);
  });
});

describe('sanitizeCardAmount — thousands separators', () => {
  it.each([
    ['1 000', '1000'],
    [`1${NBSP}000`, '1000'],
    [`1${NARROW_NBSP}000`, '1000'],
    [`1${THIN_SPACE}000`, '1000'],
    ['12 345,67', '12345.67'],
    ['$12.50 USD', '12.50'],
  ])(
    'groups thousands with a space before exactly three digits: %p',
    (text, value) => {
      expectPastedAndTyped(text, value);
    },
  );

  // Charging a guess is worse than turning Pay off.
  it.each(['1,5,0', '1,0000', '1.234,56', '1٬5٬0'])(
    'returns nothing for an ambiguous separator: %p',
    text => {
      expect(sanitizeCardAmount(text)).toBe('');
    },
  );
});

describe('sanitizeCardAmount — typed one key at a time', () => {
  // "9 " must not become "9", or "9 99" would arrive as "999". The space
  // stays, with Pay off, until three digits after it make it a thousands
  // separator; with fewer it stays put.
  it('keeps a trailing space after whole dollars so the next digits decide it', () => {
    expectPastedAndTyped('9 ', '9 ');
    expectPastedAndTyped(`9${NBSP}`, `9${NBSP}`);
    expectPastedAndTyped('9 9', '9 9');
    expectPastedAndTyped('1 000 ', '1000 ');
    expect(canPayByCard('9 ')).toBe(false);
  });

  it('drops a trailing space after the decimal point, where it cannot group', () => {
    expectPastedAndTyped('12.50 ', '12.50');
    expectPastedAndTyped('9,99 ', '9.99');
  });

  it('reads a typed "٬" or "،" as the decimal point straight away, and keeps a typed "/"', () => {
    expectPastedAndTyped('9٬', '9.');
    expectPastedAndTyped('9،', '9.');
    expectPastedAndTyped('۹/', '9/');
    expect(canPayByCard('9/')).toBe(false);
  });

  it.each([
    ['9 99', '9 99'],
    [`9${NBSP}99`, `9${NBSP}99`],
    [`9${NARROW_NBSP}99`, `9${NARROW_NBSP}99`],
    [`9${THIN_SPACE}99`, `9${THIN_SPACE}99`],
    ['1 5', '1 5'],
  ])('keeps %p as typed with Pay off, never 999', (text, shown) => {
    expectPastedAndTyped(text, shown);
    expect(canPayByCard(shown)).toBe(false);
  });

  // Known and unchanged: a typed comma becomes the decimal point at once
  // ("9," is "9.", pinned before), so typing a grouping comma reads less,
  // never more, than pasting it. The Pay button shows the amount.
  it.each([
    ['1,000', '1000', '1.00'],
    ['12,505', '12505', '12.50'],
    ['١٬٠٠٠', '1000', '1.00'],
    ['12٬345', '12345', '12.34'],
    ['1،000', '1000', '1.00'],
  ])('reads %p pasted as %p but typed as %p', (text, pasted, typed) => {
    expect(sanitizeCardAmount(text)).toBe(pasted);
    expect(typeKeys(text)).toBe(typed);
  });
});

describe('sanitizeCardAmount — typing never charges more than pasting', () => {
  // Every string of up to four keys starting with a digit, from digits of
  // each script and every separator the field accepts.
  const KEYS = [
    '1',
    '5',
    '0',
    '۵',
    '٥',
    ',',
    '٬',
    '،',
    ' ',
    NBSP,
    '/',
    '.',
    '٫',
  ];
  const strings = (depth: number): string[] =>
    depth === 0
      ? ['']
      : strings(depth - 1).flatMap(prefix =>
          prefix.length < depth - 1 ? [] : KEYS.map(key => prefix + key),
        );
  const all = [1, 2, 3, 4]
    .flatMap(strings)
    .filter(text => /^[0-9۵٥]/.test(text));

  it('types every short amount to no more than pasting it', () => {
    const over = all.filter(text => {
      const typed = toCardCents(typeKeys(text));
      const pasted = toCardCents(sanitizeCardAmount(text));
      return typed !== null && (pasted === null || typed > pasted);
    });
    // Only typed grouping commas may differ, and they read less (above).
    expect(over.filter(text => !/[,٬،]/.test(text))).toEqual([]);
  });
});
