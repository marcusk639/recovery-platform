// XL-5 / decision D2: a resident edits only their own profile fields
// (firestore.rules guests update), so the stat screens' buttons that write
// step, primarySupporterName, jobs or currentChore show only to house staff.
import React from 'react';
import { render } from '@testing-library/react-native';
import { ActionButtons } from '../StatSummaryScreen';
import { AuthProvider } from '../../context/auth';

const house = { id: 'house-1' } as any;
const resident = { id: 'resident-uid' } as any;

const tokenFor = (role: 'guest' | 'admin' | 'superAdmin') =>
  ({ claims: {}, role: { 'house-1': role } }) as any;

function renderButtons(
  role: 'guest' | 'admin' | 'superAdmin',
  needs: { left?: boolean; right?: boolean },
  overrides: { house?: any; user?: any } = {},
) {
  return render(
    <AuthProvider value={{ token: tokenFor(role) }}>
      <ActionButtons
        leftButtonLabel="CHANGE CHORE"
        rightButtonLabel="COMPLETE CHORE"
        leftButtonOnPress={jest.fn()}
        rightButtonOnPress={jest.fn()}
        user={overrides.user ?? resident}
        house={overrides.house ?? house}
        guestUserId="resident-uid"
        leftButtonTestID="left"
        rightButtonTestID="right"
        leftButtonNeedsAdmin={needs.left}
        rightButtonNeedsAdmin={needs.right}
      />
    </AuthProvider>,
  );
}

describe("ActionButtons on the resident's own record", () => {
  it('hides a staff-only button from a resident without the admin claim', () => {
    const { queryByTestId } = renderButtons('guest', { left: true });
    expect(queryByTestId('left')).toBeNull();
    expect(queryByTestId('right')).toBeTruthy();
  });

  it('hides both buttons when both are staff-only', () => {
    const { queryByTestId } = renderButtons('guest', { left: true, right: true });
    expect(queryByTestId('left')).toBeNull();
    expect(queryByTestId('right')).toBeNull();
  });

  it('shows staff-only buttons to a peer leader (admin claim) on their own record', () => {
    const { queryByTestId } = renderButtons('admin', { left: true, right: true });
    expect(queryByTestId('left')).toBeTruthy();
    expect(queryByTestId('right')).toBeTruthy();
  });

  it('keeps both buttons for a resident when neither is staff-only', () => {
    const { queryByTestId } = renderButtons('guest', {});
    expect(queryByTestId('left')).toBeTruthy();
    expect(queryByTestId('right')).toBeTruthy();
  });

  it('keeps the demo house unchanged', () => {
    const { queryByTestId } = renderButtons(
      'guest',
      { left: true, right: true },
      { house: { id: 'house-1', isDemoHouse: true } },
    );
    expect(queryByTestId('left')).toBeTruthy();
    expect(queryByTestId('right')).toBeTruthy();
  });
});

describe("ActionButtons on another resident's record", () => {
  it('shows the left (staff) button to an admin', () => {
    const { queryByTestId } = renderButtons('admin', { left: true }, { user: { id: 'staff-uid' } });
    expect(queryByTestId('left')).toBeTruthy();
    expect(queryByTestId('right')).toBeNull();
  });

  it('shows nothing to another resident', () => {
    const { queryByTestId } = renderButtons(
      'guest',
      { left: true },
      { user: { id: 'other-resident' } },
    );
    expect(queryByTestId('left')).toBeNull();
    expect(queryByTestId('right')).toBeNull();
  });
});
