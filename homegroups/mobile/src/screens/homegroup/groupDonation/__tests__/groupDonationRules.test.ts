import {
  LINK_METHODS,
  canPayByCard,
  isSuggestedAmount,
  messageOf,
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
  it('keeps digits only, so a decimal point is dropped', () => {
    expect(sanitizeCardAmount('$1,000')).toBe('1000');
    expect(sanitizeCardAmount('12.50')).toBe('1250');
    expect(sanitizeCardAmount('05')).toBe('05');
    expect(sanitizeCardAmount('abc')).toBe('');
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
});

describe('toCardCents', () => {
  it('converts whole dollars to cents', () => {
    expect(toCardCents('25')).toBe(2500);
    expect(toCardCents('1250')).toBe(125000);
    expect(toCardCents('05')).toBe(500);
  });

  it('is null below the 50-cent Stripe minimum or when not a number', () => {
    expect(toCardCents('0')).toBeNull();
    expect(toCardCents('')).toBeNull();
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
