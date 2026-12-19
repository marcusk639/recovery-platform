// D27 (OD-10, 2026-12-18): what the treasury screens offer must match the
// financial-records rules exactly. canCreate (keep the books): an owner or
// manager, or the comptroller, treasurer or president seat. canApprove: an
// owner or manager, or the treasurer or president seat; no empty-seat
// fallback. A seat counts only as officers/{role}, active, the caller's, and
// inside its term. Nobody approves a record they submitted or last edited.
let mockOfficers: any[] | undefined = [];
let mockOfficersLoading = false;
let mockMoney: 'yes' | 'no' | 'checking' = 'no';
jest.mock('../../state/queries/oxfordQueries', () => ({
  useOfficers: () => ({ data: mockOfficers, isLoading: mockOfficersLoading }),
}));
jest.mock('../../state/queries/houseTierQueries', () => ({
  useHouseMoneyAccess: () => mockMoney,
}));
jest.mock('../../../firebase-setup', () => ({ auth: { currentUser: { uid: 'me' } } }));

import { renderHook } from '@testing-library/react-native';
import { useTreasuryRole } from '../useTreasuryRole';

const LATER = { toMillis: () => Date.now() + 86400000 };
const EARLIER = { toMillis: () => Date.now() - 1000 };
const seat = (role: string, userId = 'me', extra: Record<string, unknown> = {}) => ({
  id: role,
  role,
  houseId: 'h1',
  isActive: true,
  userId,
  termEndsAt: LATER,
  ...extra,
});
const run = () => renderHook(() => useTreasuryRole('h1')).result.current;

beforeEach(() => {
  mockOfficers = [];
  mockOfficersLoading = false;
  mockMoney = 'no';
});

describe('who keeps the books and who approves', () => {
  it.each([
    ['the comptroller', [seat('comptroller')], 'no', true, false],
    ['the treasurer', [seat('treasurer')], 'no', true, true],
    ['the president', [seat('president')], 'no', true, true],
    ['the secretary', [seat('secretary')], 'no', false, false],
    ['a member with no seat', [], 'no', false, false],
    ['an owner or manager with no seat', [], 'yes', true, true],
  ] as const)('%s', (_label, officers, money, canCreate, canApprove) => {
    mockOfficers = [...officers];
    mockMoney = money;
    expect(run()).toMatchObject({ canCreate, canApprove, canViewDrafts: canCreate });
  });

  it('gives no fallback when the approving seats are empty: the comptroller still cannot approve', () => {
    mockOfficers = [seat('comptroller')];
    expect(run().canApprove).toBe(false);
  });

  it('a peer leader (no money tier) without a seat does nothing', () => {
    mockMoney = 'no';
    expect(run()).toMatchObject({ canCreate: false, canApprove: false });
  });
});

describe('which seats count', () => {
  it('ignores an old auto-id officer doc', () => {
    mockOfficers = [{ ...seat('treasurer'), id: 'abc123' }];
    expect(run()).toMatchObject({ canCreate: false, canApprove: false });
  });

  it("ignores an inactive seat, someone else's seat, and an ended term", () => {
    mockOfficers = [
      seat('treasurer', 'me', { isActive: false }),
      seat('president', 'other'),
      seat('comptroller', 'me', { termEndsAt: EARLIER }),
    ];
    expect(run()).toMatchObject({ canCreate: false, canApprove: false });
  });

  it('ignores a seat with an account but no termEndsAt', () => {
    mockOfficers = [seat('treasurer', 'me', { termEndsAt: undefined })];
    expect(run().canApprove).toBe(false);
  });
});

describe('no self-approval', () => {
  beforeEach(() => {
    mockOfficers = [seat('treasurer')];
  });

  it('may approve a record someone else submitted and last edited', () => {
    expect(run().canApproveRecord({ submittedBy: 'comp', lastEditedBy: 'comp' })).toBe(true);
  });

  it('may not approve a record they submitted, or last edited', () => {
    const role = run();
    expect(role.canApproveRecord({ submittedBy: 'me', lastEditedBy: 'comp' })).toBe(false);
    expect(role.canApproveRecord({ submittedBy: 'comp', lastEditedBy: 'me' })).toBe(false);
  });
});

describe('while loading', () => {
  it('offers nothing while the officers or the money tier load', () => {
    mockOfficers = [seat('treasurer')];
    mockMoney = 'checking';
    expect(run()).toMatchObject({ canCreate: false, canApprove: false, isLoading: true });
    mockMoney = 'no';
    mockOfficersLoading = true;
    mockOfficers = undefined;
    expect(run()).toMatchObject({ canCreate: false, isLoading: true });
  });
});
