/**
 * Who a weekly compliance report is for and why (owner decision 2026-12-15):
 * both required, trimmed, and within the server's limits
 * (regroup/functions callable/weeklyReportExport.ts), and the messages a
 * failed export shows, which never repeat a server or network error's text.
 */
import {
  checkWeeklyReportBasis,
  PDF_UNAVAILABLE_MESSAGE,
  PURPOSE_MAX,
  RECIPIENT_MAX,
  weeklyReportErrorMessage,
} from '../weeklyReportBasis';

describe('checkWeeklyReportBasis', () => {
  it('trims both values', () => {
    expect(
      checkWeeklyReportBasis({ recipient: '  County Court ', purpose: '\tReview \n' }),
    ).toEqual({
      basis: { recipient: 'County Court', purpose: 'Review' },
    });
  });

  it.each([
    ['an empty recipient', { recipient: '', purpose: 'Review' }, 'Enter who the report is for.'],
    ['a blank recipient', { recipient: '   ', purpose: 'Review' }, 'Enter who the report is for.'],
    [
      'an empty purpose',
      { recipient: 'Court', purpose: '' },
      'Enter why the report is being shared.',
    ],
    [
      'a blank purpose',
      { recipient: 'Court', purpose: ' \n ' },
      'Enter why the report is being shared.',
    ],
    [
      'a recipient over the limit',
      { recipient: 'x'.repeat(RECIPIENT_MAX + 1), purpose: 'Review' },
      'Keep the recipient to 200 characters.',
    ],
    [
      'a purpose over the limit',
      { recipient: 'Court', purpose: 'x'.repeat(PURPOSE_MAX + 1) },
      'Keep the purpose to 500 characters.',
    ],
  ])('refuses %s', (_label, values, error) => {
    expect(checkWeeklyReportBasis(values)).toEqual({ error });
  });

  it('accepts values at the limits', () => {
    const values = { recipient: 'x'.repeat(RECIPIENT_MAX), purpose: 'y'.repeat(PURPOSE_MAX) };
    expect(checkWeeklyReportBasis(values)).toEqual({ basis: values });
  });

  it('matches the server limits', () => {
    expect([RECIPIENT_MAX, PURPOSE_MAX]).toEqual([200, 500]);
  });
});

describe('weeklyReportErrorMessage', () => {
  const coded = (code: string, message = 'Resident Jane Doe: backend detail') =>
    Object.assign(new Error(message), { code });

  it.each([
    ['permission-denied', "Only the house's owners and managers can export compliance reports."],
    [
      'functions/permission-denied',
      "Only the house's owners and managers can export compliance reports.",
    ],
    ['not-found', 'This resident is no longer in this house.'],
    ['invalid-argument', 'Check who the report is for and why, then try again.'],
    ['unavailable', "Couldn't export the report. Please try again."],
    ['internal', "Couldn't export the report. Please try again."],
    ['functions/unknown', "Couldn't export the report. Please try again."],
  ])('maps %s to a fixed message, never the error text', (code, message) => {
    expect(weeklyReportErrorMessage(coded(code))).toBe(message);
  });

  it("shows the app's own uncoded message (saving the file)", () => {
    expect(weeklyReportErrorMessage(new Error('Could not save the file.'))).toBe(
      'Could not save the file.',
    );
  });

  it('shows the iOS unavailable message, which the app wrote', () => {
    expect(weeklyReportErrorMessage(new Error(PDF_UNAVAILABLE_MESSAGE))).toBe(
      PDF_UNAVAILABLE_MESSAGE,
    );
  });

  it("never shows any other uncoded error's text (a native path can name the resident)", () => {
    expect(
      weeklyReportErrorMessage(new Error('/data/Documents/compliance_g1_2026-12-07.pdf: ENOSPC')),
    ).toBe("Couldn't export the report. Please try again.");
  });

  it('falls back when there is no message', () => {
    expect(weeklyReportErrorMessage(undefined)).toBe(
      "Couldn't export the report. Please try again.",
    );
    expect(weeklyReportErrorMessage({})).toBe("Couldn't export the report. Please try again.");
  });
});
