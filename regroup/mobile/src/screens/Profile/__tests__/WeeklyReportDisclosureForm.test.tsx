/**
 * Before a weekly compliance report is exported, staff say who it is for and
 * why (owner decision 2026-12-15). Both are required and trimmed, and the
 * form hands back only valid values.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import WeeklyReportDisclosureForm from '../WeeklyReportDisclosureForm';

jest.mock('@react-native-vector-icons/fontawesome5/static', () => 'FontAwesome5Icon');
jest.mock('@react-native-vector-icons/material-icons/static', () => 'MaterialIcon');

const setup = () => {
  const onSubmit = jest.fn();
  const onCancel = jest.fn();
  const screen = render(<WeeklyReportDisclosureForm onSubmit={onSubmit} onCancel={onCancel} />);
  const fill = (recipient: string, purpose: string) => {
    fireEvent.changeText(screen.getByTestId('weekly-report-recipient'), recipient);
    fireEvent.changeText(screen.getByTestId('weekly-report-purpose'), purpose);
  };
  return { ...screen, onSubmit, onCancel, fill };
};

describe('WeeklyReportDisclosureForm', () => {
  it('hands back the trimmed recipient and purpose', () => {
    const { fill, getByTestId, onSubmit } = setup();
    fill('  County Drug Court ', ' Weekly check-in ');
    fireEvent.press(getByTestId('weekly-report-export'));
    expect(onSubmit).toHaveBeenCalledWith({
      recipient: 'County Drug Court',
      purpose: 'Weekly check-in',
    });
  });

  it.each([
    ['no recipient', '', 'Review', 'Enter who the report is for.'],
    ['a blank purpose', 'Court', '   ', 'Enter why the report is being shared.'],
  ])('refuses %s and says why', (_label, recipient, purpose, message) => {
    const { fill, getByTestId, getByText, onSubmit } = setup();
    fill(recipient, purpose);
    fireEvent.press(getByTestId('weekly-report-export'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(getByText(message)).toBeTruthy();
  });

  it('limits each field to what the server accepts', () => {
    const { getByTestId } = setup();
    expect(getByTestId('weekly-report-recipient').props.maxLength).toBe(200);
    expect(getByTestId('weekly-report-purpose').props.maxLength).toBe(500);
  });

  it('says the report is recorded and carries the federal notice', () => {
    const { getByText } = setup();
    expect(getByText(/recorded/)).toBeTruthy();
    expect(getByText(/42 CFR part 2/)).toBeTruthy();
  });

  it('cancels without exporting', () => {
    const { getByTestId, onCancel, onSubmit } = setup();
    fireEvent.press(getByTestId('weekly-report-cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
