// The portal's weekly compliance report (the phone's, printed): before it is
// built, the owner or manager says who it is for and why, and the server
// records it (owner decision 2026-12-15). Nothing prints unless that succeeds.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({
  view: 'full' as string,
  exportReport: vi.fn(),
  alert: vi.fn(),
}));
vi.mock('../src/app/useHouseAccess', () => ({ useHouseAccess: () => ({ view: state.view }) }));
vi.mock('@mobile/hooks/activity/useCurrentWeek', () => ({
  useCurrentWeek: () => ({ startDate: '2026-12-07' }),
}));
vi.mock('@mobile/state/queries/activityQueries', () => ({
  useWeekSummary: () => ({ data: { stats: { meetingsAttended: '3' } }, isLoading: false }),
}));
// It imports RN Firebase, which can't load here.
vi.mock('@mobile/services/weeklyReportRecord', () => ({
  exportRecordedWeeklyReport: state.exportReport,
}));
vi.mock('../src/adapter/react-native', () => ({ Alert: { alert: state.alert } }));

import { ComplianceExport } from '../src/app/residents/ComplianceExport';

const guest = { id: 'g1', firstName: 'Ann', lastName: 'Lee', phase: 1 };
const house = {
  id: 'h1',
  timezone: 'America/Chicago',
  phases: { 1: { rules: { meetings: '3' } } },
};
const show = () => render(<ComplianceExport guest={guest} house={house} />);
const open = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Export compliance report' }));
const fill = (recipient: string, purpose: string) => {
  fireEvent.change(screen.getByLabelText('Recipient'), { target: { value: recipient } });
  fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: purpose } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Export' }));

beforeEach(() => {
  state.view = 'full';
  state.exportReport.mockReset();
  state.exportReport.mockResolvedValue('report.pdf');
  state.alert.mockReset();
});

describe('ComplianceExport', () => {
  test('is not offered to a peer leader (limited view)', () => {
    state.view = 'limited';
    show();
    expect(screen.queryByRole('button', { name: 'Export compliance report' })).toBeNull();
  });

  test('asks who the report is for and why, and records nothing until then', () => {
    show();
    open();
    expect(screen.getByLabelText('Recipient')).toBeTruthy();
    expect(screen.getByLabelText('Purpose')).toBeTruthy();
    expect(screen.getByText(/42 CFR part 2/)).toBeTruthy();
    expect(state.exportReport).not.toHaveBeenCalled();
  });

  test('limits each field to what the server accepts', () => {
    show();
    open();
    expect(screen.getByLabelText('Recipient').getAttribute('maxlength')).toBe('200');
    expect(screen.getByLabelText('Purpose').getAttribute('maxlength')).toBe('500');
  });

  test('refuses a blank recipient and says why, recording nothing', () => {
    show();
    open();
    fill('   ', 'Weekly check-in');
    submit();
    expect(screen.getByText('Enter who the report is for.')).toBeTruthy();
    expect(state.exportReport).not.toHaveBeenCalled();
  });

  test('records and prints with the trimmed recipient and purpose, as real numbers', async () => {
    show();
    open();
    fill(' County Drug Court ', ' Weekly check-in ');
    submit();
    await waitFor(() => expect(state.exportReport).toHaveBeenCalledTimes(1));
    expect(state.exportReport).toHaveBeenCalledWith({
      houseId: 'h1',
      guest,
      stats: { meetingsAttended: 3 },
      weekStart: '2026-12-07',
      phaseRules: { meetings: 3 },
      basis: { recipient: 'County Drug Court', purpose: 'Weekly check-in' },
    });
    await waitFor(() => expect(screen.queryByLabelText('Recipient')).toBeNull());
    expect(state.alert).not.toHaveBeenCalled();
  });

  test("shows a fixed message when the server refuses, never the error's text", async () => {
    state.exportReport.mockRejectedValue(
      Object.assign(new Error('Ann Lee: backend detail'), { code: 'functions/permission-denied' }),
    );
    show();
    open();
    fill('County Drug Court', 'Weekly check-in');
    submit();
    await waitFor(() =>
      expect(state.alert).toHaveBeenCalledWith(
        'Export Failed',
        "Only the house's owners and managers can export compliance reports.",
      ),
    );
  });

  test('cancel closes the form without recording', () => {
    show();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Recipient')).toBeNull();
    expect(state.exportReport).not.toHaveBeenCalled();
  });
});
