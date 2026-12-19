import { centsToAmountText, checkPaymentAmount, parseDollarsToCents } from '../paymentAmount';

describe('parseDollarsToCents', () => {
  it.each([
    ['12', 1200],
    ['12.3', 1230],
    ['12.30', 1230],
    ['0.07', 7],
    ['150.00', 15000],
    [' 25.5 ', 2550],
    // No float error: 0.29 * 100 is 28.999999999999996 in floating point.
    ['0.29', 29],
    ['1234567.89', 123456789],
  ])('reads %p as %i cents, from the string, not a float', (text, cents) => {
    expect(parseDollarsToCents(text)).toBe(cents);
  });

  it.each(['12.345', 'abc', '', '.', '12.', '.5', '-5', '1e3', '$12', '1,200', '12.3.4'])(
    'rejects %p',
    (text) => {
      expect(parseDollarsToCents(text)).toBeNull();
    },
  );
});

describe('centsToAmountText', () => {
  it.each([
    [15000, '150.00'],
    [1230, '12.30'],
    [7, '0.07'],
  ])('shows %i cents as %p', (cents, text) => {
    expect(centsToAmountText(cents)).toBe(text);
  });
});

describe('checkPaymentAmount', () => {
  const due = 15000;

  it('accepts an amount from one cent up to the balance due', () => {
    expect(checkPaymentAmount('0.01', due)).toEqual({ cents: 1, error: null });
    expect(checkPaymentAmount('150', due)).toEqual({ cents: 15000, error: null });
  });

  it.each<[string, RegExp]>([
    ['12.345', /dollars and cents/],
    ['abc', /dollars and cents/],
    ['', /dollars and cents/],
    ['0', /more than \$0\.00/],
    ['0.00', /more than \$0\.00/],
    ['150.01', /most you can pay is \$150\.00/],
  ])('refuses %p with an inline message', (text, message) => {
    const check = checkPaymentAmount(text, due);
    expect(check.cents).toBeNull();
    expect(check.error).toMatch(message);
  });
});
