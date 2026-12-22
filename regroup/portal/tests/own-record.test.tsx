import { render, screen } from '@testing-library/react';
import { beforeEach, expect, vi } from 'vitest';

vi.mock('@mobile/navigation/types', () => ({
  Routes: new Proxy({}, { get: (_target, key) => `route-${String(key)}` }),
}));
vi.mock('@mobile/navigation/service', () => ({ navigationRef: { current: null } }));
const state = vi.hoisted(() => ({
  view: 'limited' as string,
  uid: 'u-peer' as string | undefined,
  guest: {} as object,
}));
vi.mock('react-redux', () => ({
  useSelector: (pick: (s: unknown) => unknown) => pick({ user: { user: { id: state.uid } } }),
}));
vi.mock('../src/app/useHouseAccess', () => ({ useHouseAccess: () => ({ view: state.view }) }));
vi.mock('@mobile/state/queries/guestQueries', () => ({ useGuest: () => ({ data: state.guest }) }));
// RecordSections' other imports, not under test here.
vi.mock('@mobile/components/compliance-indicator/ComplianceBreakdown', () => ({
  default: () => null,
}));
vi.mock('@mobile/hooks/activity/useCurrentWeek', () => ({
  useCurrentWeek: () => ({ startDate: '2026-12-07' }),
}));
vi.mock('@mobile/state/queries/activityQueries', () => ({
  useComplianceCheck: () => ({}),
  useWeekSummary: () => ({}),
}));
vi.mock('@mobile/util/display', () => ({ getTodaysDate: () => '2026-12-07' }));
vi.mock('@mobile/util/guest', () => ({ getOverallPercentage: () => 0 }));
vi.mock('../src/app/houses/useHouseSummary', () => ({
  useOpenDisputes: () => ({ status: 'success', data: {} }),
}));

import { documentsParams, isPeerLeaderOwnRecord } from '../src/app/residents/own-record';
import { OwnRecordGate } from '../src/app/residents/OwnRecordGate';
import { OpenItemsSection } from '../src/app/residents/RecordSections';

const NOTES = 'route-StaffNotes';
const DOCUMENTS = 'route-Documents';
let setParams: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setParams = vi.fn();
  state.view = 'limited';
  state.uid = 'u-peer';
  state.guest = { id: 'g-own', userId: 'u-peer' };
});

describe("a peer leader's own record (D26)", () => {
  test('is own only below the full view, and only for the account on the record', () => {
    expect(isPeerLeaderOwnRecord('limited', 'u1', 'u1')).toBe(true);
    expect(isPeerLeaderOwnRecord('checking', 'u1', 'u1')).toBe(true);
    expect(isPeerLeaderOwnRecord('full', 'u1', 'u1')).toBe(false);
    expect(isPeerLeaderOwnRecord('limited', 'u2', 'u1')).toBe(false);
    expect(isPeerLeaderOwnRecord('limited', undefined, undefined)).toBe(false);
    expect(isPeerLeaderOwnRecord('limited', '', '')).toBe(false);
  });

  test('opens Documents as My Documents, read-only; anyone else gets the staff tools', () => {
    expect(documentsParams('h1', { id: 'g1', firstName: 'Ann' }, true)).toEqual({
      houseId: 'h1',
      guestId: 'g1',
      title: 'My Documents',
      readOnly: true,
    });
    expect(documentsParams('h1', { id: 'g1', firstName: 'Ann' }, false)).toEqual({
      houseId: 'h1',
      guestId: 'g1',
      title: 'Ann Documents',
    });
  });

  test('has no Staff notes link on the record; other records keep it', () => {
    const { unmount } = render(
      <OpenItemsSection guest={{ id: 'g-own' }} houseId="h1" onDocuments={() => {}} ownRecord />,
    );
    expect(screen.queryByRole('link', { name: 'Staff notes' })).toBeNull();
    expect(screen.getByRole('button', { name: 'My Documents' })).toBeTruthy();
    unmount();
    render(<OpenItemsSection guest={{ id: 'g-other' }} houseId="h1" onDocuments={() => {}} />);
    expect(screen.getByRole('link', { name: 'Staff notes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Documents' })).toBeTruthy();
  });
});

const gate = (
  routeName: string,
  routeParams?: object,
  navigation: object | undefined = { setParams },
) =>
  render(
    <OwnRecordGate
      houseId="h1"
      guestId="g-own"
      routeName={routeName}
      routeParams={routeParams}
      navigation={navigation}
    >
      <p>the screen</p>
    </OwnRecordGate>,
  );

describe('OwnRecordGate, by URL (D26)', () => {
  test("refuses a peer leader's own staff notes", () => {
    gate(NOTES, { type: 'resident_note' });
    expect(screen.getByTestId('own-record-refused')).toBeTruthy();
    expect(screen.queryByText('the screen')).toBeNull();
  });

  test("opens a peer leader's own documents only read-only", () => {
    gate(DOCUMENTS, { guestId: 'g-own' });
    expect(setParams).toHaveBeenCalledWith({ readOnly: true, title: 'My Documents' });
    expect(screen.queryByText('the screen')).toBeNull();
  });

  test('shows the documents once they are read-only', () => {
    gate(DOCUMENTS, { guestId: 'g-own', readOnly: true });
    expect(screen.getByText('the screen')).toBeTruthy();
    expect(setParams).not.toHaveBeenCalled();
  });

  test('without a way to make them read-only, refuses rather than shows the staff tools', () => {
    gate(DOCUMENTS, { guestId: 'g-own' }, {});
    expect(screen.getByTestId('own-record-refused')).toBeTruthy();
  });

  test("refuses the shift log opened on a peer leader's own resident notes", () => {
    gate('portalShiftLog', { type: 'resident_note', guestId: 'g-own' });
    expect(screen.getByTestId('own-record-refused')).toBeTruthy();
    expect(screen.queryByText('the screen')).toBeNull();
  });

  test('does not touch documents while the role is checked', () => {
    state.view = 'checking';
    gate(DOCUMENTS, { guestId: 'g-own' });
    expect(setParams).not.toHaveBeenCalled();
    expect(screen.queryByText('the screen')).toBeNull();
  });

  test('waits while the role is checked', () => {
    state.view = 'checking';
    gate(NOTES);
    expect(screen.getByRole('status').textContent).toMatch(/checking/i);
    expect(screen.queryByText('the screen')).toBeNull();
  });

  test('leaves owners, managers and other residents alone', () => {
    state.view = 'full';
    const { unmount } = gate(NOTES);
    expect(screen.getByText('the screen')).toBeTruthy();
    unmount();
    state.view = 'limited';
    state.guest = { id: 'g-own', userId: 'someone-else' };
    gate(NOTES);
    expect(screen.getByText('the screen')).toBeTruthy();
  });

  test('leaves the rest of a peer leader’s own record alone', () => {
    gate('route-MeetingSummary');
    expect(screen.getByText('the screen')).toBeTruthy();
  });
});
