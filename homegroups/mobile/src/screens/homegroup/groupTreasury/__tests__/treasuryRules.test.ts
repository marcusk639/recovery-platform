import {
  canManageTreasury,
  findTreasurerPosition,
  firstAdminName,
  firstError,
  formatMoney,
  formatTransactionAmount,
  handoffsForGroup,
  isLegacyTreasurer,
  isSubscriptionActive,
  reserveInputFor,
  shouldFetchStats,
  shouldFetchTransactions,
  transactionColor,
  validateReserveInput,
} from '../treasuryRules';
import type {HomeGroup} from '../../../../types';

const group = (fields: Partial<HomeGroup>) => fields as HomeGroup;

describe('isSubscriptionActive', () => {
  it('is true while active or in an unexpired trial', () => {
    const t = (isInTrial: boolean, isActive: boolean, isExpired: boolean) =>
      isSubscriptionActive({isInTrial, isActive, isExpired});
    expect(t(false, true, false)).toBe(true);
    expect(t(false, true, true)).toBe(true);
    expect(t(true, false, false)).toBe(true);
    expect(t(true, false, true)).toBe(false);
    expect(t(false, false, false)).toBe(false);
  });
});

describe('canManageTreasury', () => {
  it('is true for an admin or a treasurer', () => {
    expect(canManageTreasury(true, false)).toBe(true);
    expect(canManageTreasury(false, true)).toBe(true);
    expect(canManageTreasury(false, false)).toBe(false);
  });
});

describe('isLegacyTreasurer', () => {
  it('reads the legacy treasurers array', () => {
    expect(isLegacyTreasurer(group({treasurers: ['u1']}), 'u1')).toBe(true);
    expect(isLegacyTreasurer(group({treasurers: ['u1']}), 'u2')).toBe(false);
    expect(isLegacyTreasurer(group({}), 'u1')).toBe(false);
    expect(isLegacyTreasurer(undefined, 'u1')).toBe(false);
  });

  it('matches an empty-string entry when there is no user', () => {
    expect(isLegacyTreasurer(group({treasurers: ['']}), undefined)).toBe(true);
  });
});

describe('findTreasurerPosition', () => {
  const positions = [
    {id: 'a', name: 'Secretary', currentHolderId: 'u1'},
    {id: 'b', name: 'TreasureR', currentHolderId: 'u2'},
    {id: 'c', name: 'treasurer', currentHolderId: 'u1'},
  ];
  it('finds the treasurer position the user holds, ignoring case', () => {
    expect(findTreasurerPosition(positions, 'u1')?.id).toBe('c');
    expect(findTreasurerPosition(positions, 'u2')?.id).toBe('b');
    expect(findTreasurerPosition(positions, 'u3')).toBeUndefined();
  });

  it('does not match "Assistant Treasurer"', () => {
    const assistant = [
      {id: 'x', name: 'Assistant Treasurer', currentHolderId: 'u1'},
    ];
    expect(findTreasurerPosition(assistant, 'u1')).toBeUndefined();
  });
});

describe('firstAdminName', () => {
  const members = [
    {userId: 'm', name: 'Member'},
    {userId: 'a1', name: 'One'},
    {userId: 'a2', name: 'Two'},
  ];
  it('names the first admin in member order', () => {
    expect(firstAdminName(group({admins: ['a2', 'a1']}), members)).toBe('One');
  });

  it('is undefined with no admins, no record or an empty name', () => {
    expect(firstAdminName(group({admins: []}), members)).toBeUndefined();
    expect(firstAdminName(undefined, members)).toBeUndefined();
    expect(firstAdminName(group({admins: ['z']}), members)).toBeUndefined();
    const blank = [{userId: 'a1', name: ''}];
    expect(firstAdminName(group({admins: ['a1']}), blank)).toBeUndefined();
  });
});

describe('handoffsForGroup', () => {
  it('keeps only this group, in order', () => {
    const list = [
      {id: '1', groupId: 'g1'},
      {id: '2', groupId: 'g2'},
      {id: '3', groupId: 'g1'},
    ];
    expect(handoffsForGroup(list, 'g1').map(h => h.id)).toEqual(['1', '3']);
  });
});

describe('formatMoney', () => {
  it('prefixes a dollar sign and fixes two decimals', () => {
    expect(formatMoney(100)).toBe('$100.00');
    expect(formatMoney(1234567.891)).toBe('$1234567.89');
    expect(formatMoney(0)).toBe('$0.00');
  });

  it('keeps toFixed rounding and puts a minus after the dollar sign', () => {
    expect(formatMoney(1.005)).toBe('$1.00');
    expect(formatMoney(-50)).toBe('$-50.00');
  });
});

describe('formatTransactionAmount', () => {
  it('signs by type and shows the absolute amount', () => {
    expect(formatTransactionAmount({type: 'income', amount: 12.5})).toBe(
      '+$12.50',
    );
    expect(formatTransactionAmount({type: 'income', amount: -3})).toBe(
      '+$3.00',
    );
    expect(formatTransactionAmount({type: 'expense', amount: 7.25})).toBe(
      '-$7.25',
    );
    expect(formatTransactionAmount({type: 'expense', amount: -7.25})).toBe(
      '-$7.25',
    );
  });
});

describe('transactionColor', () => {
  it('is green for income and red for anything else', () => {
    expect(transactionColor('income')).toBe('#4CAF50');
    expect(transactionColor('expense')).toBe('#F44336');
  });
});

describe('validateReserveInput', () => {
  it('accepts 0 to 10,000 with parseFloat semantics', () => {
    expect(validateReserveInput('750')).toEqual({ok: true, amount: 750});
    expect(validateReserveInput('0')).toEqual({ok: true, amount: 0});
    expect(validateReserveInput('10000')).toEqual({ok: true, amount: 10000});
    expect(validateReserveInput('12abc')).toEqual({ok: true, amount: 12});
    expect(validateReserveInput('1,500')).toEqual({ok: true, amount: 1});
  });

  it('rejects non-numbers and negatives as invalid', () => {
    const invalid = {ok: false, message: 'Please enter a valid amount'};
    expect(validateReserveInput('abc')).toEqual(invalid);
    expect(validateReserveInput('')).toEqual(invalid);
    expect(validateReserveInput('-0.01')).toEqual(invalid);
  });

  it('rejects anything over 10,000', () => {
    expect(validateReserveInput('10000.01')).toEqual({
      ok: false,
      message: 'Prudent reserve cannot exceed $10,000',
    });
  });
});

describe('reserveInputFor', () => {
  it('stringifies the reserve, defaulting to 600 when missing', () => {
    expect(reserveInputFor(250.5)).toBe('250.5');
    expect(reserveInputFor(0)).toBe('0');
    expect(reserveInputFor(undefined)).toBe('600');
  });
});

describe('fetch rules', () => {
  it('fetches transactions when none are loaded or the status is idle', () => {
    expect(shouldFetchTransactions(0, 'succeeded')).toBe(true);
    expect(shouldFetchTransactions(3, 'idle')).toBe(true);
    expect(shouldFetchTransactions(3, 'succeeded')).toBe(false);
    expect(shouldFetchTransactions(3, 'loading')).toBe(false);
  });

  it('fetches stats when missing or the status is idle', () => {
    expect(shouldFetchStats(false, 'succeeded')).toBe(true);
    expect(shouldFetchStats(true, 'idle')).toBe(true);
    expect(shouldFetchStats(true, 'failed')).toBe(false);
  });
});

describe('firstError', () => {
  it('returns the first truthy error', () => {
    expect(firstError('a', 'b', 'c')).toBe('a');
    expect(firstError(null, undefined, 'c')).toBe('c');
    expect(firstError(null, null, null)).toBeFalsy();
  });
});
