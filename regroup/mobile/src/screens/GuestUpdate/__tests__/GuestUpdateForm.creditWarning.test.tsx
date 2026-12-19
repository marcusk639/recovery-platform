/**
 * Owner decision OD-4 ("use rent first"): a combined rent + chore-fee payment
 * pays rentOwed first, so a resident can hold a rent credit (rentOwed < 0)
 * while their chore fees stay. Staff clearing or lowering those fees are told
 * the credit stays in place, before the save.
 */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Alert } from 'react-native';

import GuestUpdateForm from '../GuestUpdateForm';
import { choreFeeCreditWarning } from '../guestFormValues';
import { Guest } from '../../../entities/Guest';

const baseGuest = {
  id: 'g1',
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane@example.com',
  phoneNumber: '5551234567',
  sobrietyDate: '',
  drugOfChoice: 'none',
  dailyHabit: 'none',
  rentOwed: -2500,
  choreFees: 2500,
  phase: 1,
  houseId: 'h1',
} as unknown as Guest;

const mockMutateAsync = jest.fn();
const mockGuestRef: { current: Guest } = { current: baseGuest };

jest.mock('../../../hooks/useSelectedGuest', () => ({
  useSelectedGuest: () => ({ guest: mockGuestRef.current }),
}));
jest.mock('../../../state/queries/guestQueries', () => ({
  useGuests: () => ({ data: {} }),
  useUpdateGuest: () => ({ mutateAsync: mockMutateAsync }),
}));
jest.mock('../../../state/queries/houseTierQueries', () => ({
  useMayEditGuestMoney: () => true,
}));
jest.mock('../../../util/logging', () => ({ logException: jest.fn(), logDebug: jest.fn() }));

const CREDIT_TEXT =
  'This resident has a rent credit of $25.00 from a combined payment. Clearing the fees leaves that credit in place.';

async function submitWithChoreFees(dollars: string) {
  const screen = render(
    <GuestUpdateForm navigation={{ navigate: jest.fn(), goBack: jest.fn() } as never} />,
  );
  fireEvent.changeText(screen.getByTestId('guest-chorefees-input'), dollars);
  fireEvent.press(screen.getByTestId('create-guest-button'));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return screen;
}

describe('choreFeeCreditWarning', () => {
  it('warns when fees go down while the resident holds a rent credit', () => {
    expect(choreFeeCreditWarning(baseGuest, { choreFees: { from: 2500, to: 0 } })).toBe(
      CREDIT_TEXT,
    );
  });

  it('says nothing when rent owed is zero or more', () => {
    for (const rentOwed of [0, 5000]) {
      const guest = { ...baseGuest, rentOwed } as Guest;
      expect(choreFeeCreditWarning(guest, { choreFees: { from: 2500, to: 0 } })).toBeNull();
    }
  });

  it('says nothing when the fees are not lowered', () => {
    expect(choreFeeCreditWarning(baseGuest, {})).toBeNull();
    expect(choreFeeCreditWarning(baseGuest, { choreFees: { from: 2500, to: 3000 } })).toBeNull();
  });

  it('uses the rent owed the same save sets', () => {
    expect(
      choreFeeCreditWarning(baseGuest, {
        choreFees: { from: 2500, to: 0 },
        rentOwed: { from: -2500, to: 0 },
      }),
    ).toBeNull();
  });
});

describe('GuestUpdateForm chore-fee clearing with a rent credit', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    mockMutateAsync.mockReset().mockResolvedValue(undefined);
    mockGuestRef.current = baseGuest;
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => alertSpy.mockRestore());

  it('asks before saving when rentOwed < 0, and saves on confirm', async () => {
    await submitWithChoreFees('0');

    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('Rent credit', CREDIT_TEXT, expect.any(Array));
    const buttons = alertSpy.mock.calls[0][2] as Array<{ text: string; onPress?: () => void }>;
    await act(async () => {
      buttons.find((b) => b.text === 'Save')?.onPress?.();
    });
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
  });

  it('saves without asking when rentOwed >= 0', async () => {
    mockGuestRef.current = { ...baseGuest, rentOwed: 0 } as Guest;
    await submitWithChoreFees('0');

    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
  });
});
