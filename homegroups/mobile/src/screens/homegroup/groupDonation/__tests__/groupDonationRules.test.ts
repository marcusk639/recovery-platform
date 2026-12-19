import {
  LINK_METHODS,
  canPayByCard,
  isSuggestedAmount,
  messageOf,
  parseCardDollars,
  parseConfirmedAmount,
  parseCustomAmount,
  paymentAppUrl,
  paymentWebUrl,
  sanitizeCardAmount,
  toCardCents,
  zelleInstructions,
} from '../groupDonationRules';

describe('isSuggestedAmount', () => {
  it('is true only for the four preset chips', () => {
    expect([5, 10, 20, 50].every(isSuggestedAmount)).toBe(true);
    expect([1, 15, 100].some(isSuggestedAmount)).toBe(false);
  });
});

describe('parseCustomAmount', () => {
  it('reads whole dollars, dropping any cents', () => {
    expect(parseCustomAmount('15')).toBe(15);
    expect(parseCustomAmount('12.75')).toBe(12);
    expect(parseCustomAmount('7abc')).toBe(7);
  });

  it('is null for anything that is not a positive number', () => {
    ['abc', '0', '-5', '', undefined].forEach(value =>
      expect(parseCustomAmount(value)).toBeNull(),
    );
  });
});

describe('sanitizeCardAmount', () => {
  it('keeps the decimal point, so "12.50" stays "12.50"', () => {
    expect(sanitizeCardAmount('12.50')).toBe('12.50');
    expect(sanitizeCardAmount('12.5')).toBe('12.5');
    expect(sanitizeCardAmount('12.')).toBe('12.');
    expect(sanitizeCardAmount('.5')).toBe('.5');
  });

  it('strips everything that is not a digit or a decimal point', () => {
    expect(sanitizeCardAmount('$1,000')).toBe('1000');
    expect(sanitizeCardAmount('$12.50 USD')).toBe('12.50');
    expect(sanitizeCardAmount('-5')).toBe('5');
    expect(sanitizeCardAmount('05')).toBe('05');
    expect(sanitizeCardAmount('abc')).toBe('');
  });

  it('keeps one decimal point and at most two decimal places', () => {
    expect(sanitizeCardAmount('12.505')).toBe('12.50');
    expect(sanitizeCardAmount('12.5.')).toBe('12.5');
    expect(sanitizeCardAmount('1.2.3')).toBe('1.23');
    expect(sanitizeCardAmount('..5')).toBe('.5');
  });

  // keyboardType="numeric" is UIKeyboardTypeDecimalPad on iOS (RN 0.72's
  // RCTConvert.m), which shows the region's decimal separator, "," in many
  // regions. On Android it is a signed decimal number keyboard, and RN's
  // ReactEditText accepts any character the keyboard app sends.
  it('reads a lone comma with at most two digits after it as the decimal point', () => {
    expect(sanitizeCardAmount('9,99')).toBe('9.99');
    expect(sanitizeCardAmount('9,5')).toBe('9.5');
    expect(sanitizeCardAmount('9,')).toBe('9.');
    expect(sanitizeCardAmount(',5')).toBe('.5');
    expect(sanitizeCardAmount('12,505')).toBe('12505');
  });

  it('strips commas that group thousands', () => {
    expect(sanitizeCardAmount('1,000')).toBe('1000');
    expect(sanitizeCardAmount('1,000,000')).toBe('1000000');
    expect(sanitizeCardAmount('1,000.50')).toBe('1000.50');
    expect(sanitizeCardAmount('1,5,0')).toBe('150');
  });

  // Arabic and Persian keyboards type "٫" (U+066B) as the decimal point and
  // may type Arabic-Indic (U+0660-0669) or Persian (U+06F0-06F9) digits.
  it('reads the Arabic decimal separator "٫" as the decimal point', () => {
    expect(sanitizeCardAmount('12٫50')).toBe('12.50');
    expect(sanitizeCardAmount('12٫5')).toBe('12.5');
    expect(sanitizeCardAmount('12٫505')).toBe('12.50');
    expect(sanitizeCardAmount('٫5')).toBe('.5');
    expect(sanitizeCardAmount('9٫')).toBe('9.');
  });

  it('reads Arabic-Indic and Persian digits as 0-9', () => {
    expect(sanitizeCardAmount('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(sanitizeCardAmount('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(sanitizeCardAmount('١٢٫٥٠')).toBe('12.50');
    expect(sanitizeCardAmount('۱۲٫۵۰')).toBe('12.50');
    expect(sanitizeCardAmount('1٢.5٠')).toBe('12.50');
  });

  it('strips the Arabic thousands separator "٬", even before two digits', () => {
    expect(sanitizeCardAmount('١٬٠٠٠')).toBe('1000');
    expect(sanitizeCardAmount('1٬000٫50')).toBe('1000.50');
    expect(sanitizeCardAmount('1٬50')).toBe('150');
    expect(sanitizeCardAmount('1٬5')).toBe('15');
  });
});

describe('parseCardDollars', () => {
  it('reads dollars and cents', () => {
    expect(parseCardDollars('12.50')).toBe(12.5);
    expect(parseCardDollars('12.5')).toBe(12.5);
    expect(parseCardDollars('12')).toBe(12);
    expect(parseCardDollars('12.')).toBe(12);
    expect(parseCardDollars('.5')).toBe(0.5);
    expect(parseCardDollars('05')).toBe(5);
    expect(parseCardDollars('0')).toBe(0);
  });

  it('is NaN for empty or invalid input', () => {
    ['', '.', 'abc', '1.2.3', '12abc', '-5', ' '].forEach(value =>
      expect(parseCardDollars(value)).toBeNaN(),
    );
  });
});

describe('canPayByCard', () => {
  it('needs at least one whole dollar', () => {
    expect(canPayByCard('')).toBe(false);
    expect(canPayByCard('0')).toBe(false);
    expect(canPayByCard('00')).toBe(false);
    expect(canPayByCard('1')).toBe(true);
    expect(canPayByCard('05')).toBe(true);
  });

  it('applies the same $1 threshold to dollars and cents', () => {
    expect(canPayByCard('.')).toBe(false);
    expect(canPayByCard('.5')).toBe(false);
    expect(canPayByCard('0.99')).toBe(false);
    expect(canPayByCard('1.00')).toBe(true);
    expect(canPayByCard('12.50')).toBe(true);
  });
});

describe('toCardCents', () => {
  it('converts dollars and cents to cents', () => {
    expect(toCardCents('12.50')).toBe(1250);
    expect(toCardCents('12.5')).toBe(1250);
    expect(toCardCents('12')).toBe(1200);
    expect(toCardCents('25')).toBe(2500);
    expect(toCardCents('05')).toBe(500);
    expect(toCardCents('0.50')).toBe(50);
  });

  it('rounds to whole cents instead of keeping floating-point error', () => {
    // 19.99 * 100 is 1998.9999999999998 and 4.35 * 100 is 434.99999999999994.
    expect(toCardCents('19.99')).toBe(1999);
    expect(toCardCents('4.35')).toBe(435);
    expect(toCardCents('1.1')).toBe(110);
    ['19.99', '4.35', '1.1', '0.57', '12.5'].forEach(value =>
      expect(Number.isInteger(toCardCents(value))).toBe(true),
    );
  });

  it('charges a comma-decimal amount in cents, not 100x', () => {
    expect(toCardCents(sanitizeCardAmount('9,99'))).toBe(999);
    expect(toCardCents(sanitizeCardAmount('12,5'))).toBe(1250);
  });

  it('is null below the 50-cent Stripe minimum or when not a number', () => {
    expect(toCardCents('0')).toBeNull();
    expect(toCardCents('0.1')).toBeNull();
    expect(toCardCents('0.49')).toBeNull();
    expect(toCardCents('')).toBeNull();
    expect(toCardCents('.')).toBeNull();
    expect(toCardCents('abc')).toBeNull();
  });
});

describe('parseConfirmedAmount', () => {
  it('reads dollars and cents', () => {
    expect(parseConfirmedAmount('12.5')).toBe(12.5);
    expect(parseConfirmedAmount('10')).toBe(10);
    expect(parseConfirmedAmount('7abc')).toBe(7);
  });

  it('is null for anything that is not a positive number', () => {
    ['abc', '0', '-3', '.', ''].forEach(value =>
      expect(parseConfirmedAmount(value)).toBeNull(),
    );
  });
});

describe('paymentAppUrl', () => {
  it('builds the Venmo app link with an encoded note and the amount', () => {
    expect(paymentAppUrl('venmo', 'alice', 10, 'A & B')).toBe(
      'venmo://paycharge?txn=pay&recipients=alice&note=Donation%20to%20A%20%26%20B&amount=10',
    );
  });

  it('falls back to "group" in the Venmo note and omits a zero amount', () => {
    expect(paymentAppUrl('venmo', 'alice', 0, '')).toBe(
      'venmo://paycharge?txn=pay&recipients=alice&note=Donation%20to%20group',
    );
  });

  it('puts the amount in the Cash App and PayPal paths', () => {
    expect(paymentAppUrl('cashApp', 'bob', 20, 'G')).toBe(
      'https://cash.app/$bob/20',
    );
    expect(paymentAppUrl('paypal', 'carol', 5, 'G')).toBe(
      'https://paypal.me/carol/5',
    );
    expect(paymentAppUrl('cashApp', 'bob', 0, 'G')).toBe(
      'https://cash.app/$bob',
    );
    expect(paymentAppUrl('paypal', 'carol', 0, 'G')).toBe(
      'https://paypal.me/carol',
    );
  });

  it('uses the stored handle verbatim', () => {
    expect(paymentAppUrl('cashApp', '$bob', 10, 'G')).toBe(
      'https://cash.app/$$bob/10',
    );
  });
});

describe('paymentWebUrl', () => {
  it('drops the amount for Venmo only', () => {
    expect(paymentWebUrl('venmo', 'alice', 10)).toBe(
      'https://venmo.com/u/alice',
    );
    expect(paymentWebUrl('cashApp', 'bob', 10)).toBe(
      'https://cash.app/$bob/10',
    );
    expect(paymentWebUrl('paypal', 'carol', 10)).toBe(
      'https://paypal.me/carol/10',
    );
  });
});

describe('zelleInstructions', () => {
  it('names the amount, the handle and the memo', () => {
    expect(zelleInstructions(20, 'z@x.org', 'Test Group')).toBe(
      'Open your banking app and send $20 to:\n\nz@x.org\n\nInclude "Test Group" in the memo.',
    );
  });
});

describe('LINK_METHODS', () => {
  it('labels each method as the buttons and treasury show it', () => {
    expect(
      Object.values(LINK_METHODS).map(m => [
        m.testID,
        m.icon,
        m.title(10),
        m.subtitle('h'),
      ]),
    ).toEqual([
      ['venmo-button', 'V', 'Pay $10 with Venmo', '@h'],
      ['cashapp-button', '$', 'Pay $10 with Cash App', '$h'],
      ['paypal-button', 'P', 'Pay $10 with PayPal', 'paypal.me/h'],
      ['zelle-button', 'Z', 'Send $10 via Zelle', 'h'],
    ]);
  });
});

describe('messageOf', () => {
  it("reads an error's message, if it has one", () => {
    expect(messageOf(new Error('boom'))).toBe('boom');
    expect(messageOf({})).toBeUndefined();
  });
});
