import {
  canAccessTreasury,
  errorMessage,
  formatCurrency,
  isNextMonthDisabled,
  isShareDismissal,
  isSubscriptionActive,
  positiveCategoryEntries,
  sortByCreatedAt,
  toError,
} from '../treasuryReportRules';
import type {Transaction} from '../../../../types/domain/treasury';

describe('formatCurrency', () => {
  it.each([
    [0, '$0.00'],
    [-0, '$0.00'],
    [12.5, '$12.50'],
    [-12.5, '$12.50'],
    [1.005, '$1.00'],
    [0.005, '$0.01'],
    [1234567.891, '$1234567.89'],
  ])('%p -> %s', (amount, text) => {
    expect(formatCurrency(amount)).toBe(text);
  });
});

describe('canAccessTreasury', () => {
  const group = {admins: ['a1'], treasurers: ['t1']};
  it('allows admins, listed treasurers and position holders', () => {
    expect(canAccessTreasury(group, 'a1', false)).toBe(true);
    expect(canAccessTreasury(group, 't1', false)).toBe(true);
    expect(canAccessTreasury(group, 'm1', true)).toBe(true);
  });

  it('denies members, missing groups and missing treasurer lists', () => {
    expect(canAccessTreasury(group, 'm1', false)).toBe(false);
    expect(canAccessTreasury(undefined, 'a1', false)).toBe(false);
    expect(canAccessTreasury({admins: []}, 't1', false)).toBe(false);
  });

  it('lets a position holder in even with no group loaded', () => {
    expect(canAccessTreasury(undefined, 'm1', true)).toBe(true);
  });
});

describe('isSubscriptionActive', () => {
  it.each([
    [{isInTrial: true, isExpired: false, isActive: false}, true],
    [{isInTrial: true, isExpired: true, isActive: false}, false],
    [{isInTrial: false, isExpired: false, isActive: true}, true],
    [{isInTrial: true, isExpired: true, isActive: true}, true],
    [{isInTrial: false, isExpired: false, isActive: false}, false],
  ])('%p -> %p', (trial, active) => {
    expect(isSubscriptionActive(trial)).toBe(active);
  });
});

describe('isNextMonthDisabled', () => {
  const now = new Date(2026, 2, 15, 14, 5);
  it('is disabled when a month on is after now', () => {
    expect(isNextMonthDisabled(new Date(2026, 2, 15, 14, 6), now)).toBe(true);
  });
  it('is enabled when a month on is exactly now or earlier', () => {
    expect(isNextMonthDisabled(new Date(2026, 1, 15, 14, 5), now)).toBe(false);
    expect(isNextMonthDisabled(new Date(2026, 1, 1), now)).toBe(false);
  });
});

describe('positiveCategoryEntries', () => {
  it('keeps positive amounts in order', () => {
    expect(positiveCategoryEntries({b: 2, a: 0, c: -1, d: 0.01})).toEqual([
      ['b', 2],
      ['d', 0.01],
    ]);
  });
  it('handles a missing map', () => {
    expect(positiveCategoryEntries(undefined)).toEqual([]);
  });
});

describe('sortByCreatedAt', () => {
  const t = (id: string, createdAt?: Date) => ({id, createdAt} as Transaction);
  it('sorts a copy oldest first, undated first', () => {
    const input = [
      t('late', new Date(2026, 2, 20)),
      t('none'),
      t('early', new Date(2026, 2, 1)),
    ];
    expect(sortByCreatedAt(input).map(x => x.id)).toEqual([
      'none',
      'early',
      'late',
    ]);
    expect(input.map(x => x.id)).toEqual(['late', 'none', 'early']);
  });
});

describe('error helpers', () => {
  it('keeps Errors and wraps anything else', () => {
    const e = new Error('x');
    expect(toError(e)).toBe(e);
    expect(toError('boom')).toEqual(new Error('boom'));
    expect(toError(42)).toEqual(new Error('42'));
  });

  it('uses the Error message or the fallback', () => {
    expect(errorMessage(new Error('x'), 'fallback')).toBe('x');
    expect(errorMessage('x', 'fallback')).toBe('fallback');
  });

  it('recognises only the exact dismissal message', () => {
    expect(isShareDismissal('User did not share')).toBe(true);
    expect(isShareDismissal('user did not share')).toBe(false);
  });
});
