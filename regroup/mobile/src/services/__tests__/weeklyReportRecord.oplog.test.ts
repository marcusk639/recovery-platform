/**
 * The weekly compliance report is recorded on the server before it is built
 * (owner decision 2026-12-15): recordWeeklyReportExport calls the
 * recordWeeklyReportExport callable, and exportRecordedWeeklyReport builds the
 * PDF only once that succeeded, printing the recipient, purpose and the 42 CFR
 * part 2 notice the server returned.
 */
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/auth', () => require('../../../__mocks__/firebase-modular/auth'));

import { Platform } from 'react-native';
import { generatePDF } from 'react-native-html-to-pdf';
import { failNext, getOpLog, resetOpLog, seedCall } from '../../../__mocks__/firebase-modular/log';
import { exportRecordedWeeklyReport, recordWeeklyReportExport } from '../weeklyReportRecord';

const NOTICE =
  'This record which has been disclosed to you is protected by Federal confidentiality rules (42 CFR part 2).';
const originalOS = Platform.OS;
const setOS = (os: string) =>
  Object.defineProperty(Platform, 'OS', { get: () => os, configurable: true });

const guest = { id: 'g1', firstName: 'Jane', lastName: 'Doe', phase: 1 } as any;
const stats = { meetingsAttended: 3, choresCompleted: 1, hoursWorked: 20 } as any;
const rules = { meetings: 3, chore: true, work: 20 } as any;
const params = {
  houseId: 'h1',
  guest,
  stats,
  weekStart: '2026-12-07',
  phaseRules: rules,
  basis: { recipient: 'County Drug Court', purpose: 'Weekly check-in' },
};

beforeEach(() => {
  resetOpLog();
  setOS('android');
  (generatePDF as jest.Mock).mockReset();
  (generatePDF as jest.Mock).mockResolvedValue({ filePath: '/data/Documents/report.pdf' });
});
afterAll(() => setOS(originalOS));

describe('recordWeeklyReportExport', () => {
  it('calls the callable with the house, resident, week, recipient and purpose', async () => {
    seedCall('recordWeeklyReportExport', { exportId: 'x1', notice: NOTICE });

    const result = await recordWeeklyReportExport({
      houseId: 'h1',
      guestId: 'g1',
      weekStart: '2026-12-07',
      recipient: 'County Drug Court',
      purpose: 'Weekly check-in',
    });

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'recordWeeklyReportExport',
        data: {
          houseId: 'h1',
          guestId: 'g1',
          weekStart: '2026-12-07',
          recipient: 'County Drug Court',
          purpose: 'Weekly check-in',
        },
      },
    ]);
    expect(result).toEqual({ exportId: 'x1', notice: NOTICE });
  });

  it('refuses an answer without the notice, as an internal failure', async () => {
    seedCall('recordWeeklyReportExport', { exportId: 'x1' });
    await expect(
      recordWeeklyReportExport({
        houseId: 'h1',
        guestId: 'g1',
        weekStart: '2026-12-07',
        ...params.basis,
      }),
    ).rejects.toMatchObject({ code: 'internal' });
  });
});

describe('exportRecordedWeeklyReport', () => {
  it('records the report, then builds the PDF with the recipient, purpose and notice', async () => {
    seedCall('recordWeeklyReportExport', { exportId: 'x1', notice: NOTICE });

    const path = await exportRecordedWeeklyReport(params);

    expect(path).toBe('/data/Documents/report.pdf');
    expect(getOpLog().map((e) => e.path)).toEqual(['recordWeeklyReportExport']);
    const { html } = (generatePDF as jest.Mock).mock.calls[0][0];
    expect(html).toContain('County Drug Court');
    expect(html).toContain('Weekly check-in');
    expect(html).toContain('42 CFR part 2');
  });

  it('trims the recipient and purpose before recording them', async () => {
    seedCall('recordWeeklyReportExport', { exportId: 'x1', notice: NOTICE });
    await exportRecordedWeeklyReport({
      ...params,
      basis: { recipient: '  County Drug Court ', purpose: ' Weekly check-in\n' },
    });
    expect(getOpLog()[0].data).toMatchObject(params.basis);
  });

  it('builds nothing when the server refuses the record', async () => {
    const refusal = Object.assign(new Error('denied'), { code: 'permission-denied' });
    failNext('call', refusal, 'recordWeeklyReportExport');

    await expect(exportRecordedWeeklyReport(params)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('builds nothing, and gives the failure a code, when the call fails without one', async () => {
    failNext('call', new Error('socket hang up'), 'recordWeeklyReportExport');

    await expect(exportRecordedWeeklyReport(params)).rejects.toMatchObject({ code: 'unknown' });
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('records nothing for a blank recipient or purpose', async () => {
    await expect(
      exportRecordedWeeklyReport({ ...params, basis: { recipient: ' ', purpose: 'x' } }),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(getOpLog()).toEqual([]);
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('records nothing where PDF export is unavailable (iOS)', async () => {
    setOS('ios');
    await expect(exportRecordedWeeklyReport(params)).rejects.toThrow(
      'PDF export is temporarily unavailable on iOS',
    );
    expect(getOpLog()).toEqual([]);
    expect(generatePDF).not.toHaveBeenCalled();
  });
});
