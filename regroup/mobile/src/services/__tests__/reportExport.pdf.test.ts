/**
 * exportWeeklyReportPDF on react-native-html-to-pdf 1.3.0 (RN 0.88 upgrade, Task 6): the
 * library's named generatePDF replaces 0.12's default `.convert`, with the same options.
 * PDF export stays Android-only (isPDFExportAvailable), as before the upgrade.
 */
import { Platform } from 'react-native';
import { generatePDF } from 'react-native-html-to-pdf';
import { exportWeeklyReportPDF, isPDFExportAvailable } from '../reportExport';

const guest = { id: 'guest-1', firstName: 'A', lastName: 'B' } as any;
const stats = {} as any;
const rules = {} as any;
const disclosure = { recipient: 'County Drug Court', purpose: 'Weekly check-in', notice: 'Notice.' };

const setOS = (os: 'ios' | 'android') => Object.defineProperty(Platform, 'OS', { get: () => os, configurable: true });
const originalOS = Platform.OS;

afterEach(() => {
  setOS(originalOS as 'ios' | 'android');
  (generatePDF as jest.Mock).mockClear();
});

describe('exportWeeklyReportPDF', () => {
  // M2 (owner 2026-12-17): no `directory`. With one, 1.3.0 on Android writes to
  // getExternalFilesDir(null)/Documents, where a process death during the Save
  // dialog leaves the report; without, getTempFile puts it in the app's cacheDir
  // (createTempFile adds a random suffix to the name).
  it('calls generatePDF with the html and file name but no directory (the app cache), and returns the path', async () => {
    setOS('android');
    const cachePath = '/data/user/0/com.regroup.app/cache/compliance_guest-1_2026-10-058812345.pdf';
    (generatePDF as jest.Mock).mockResolvedValueOnce({ filePath: cachePath });

    const path = await exportWeeklyReportPDF(guest, stats, '2026-10-05', rules, disclosure);

    expect(path).toBe(cachePath);
    expect(generatePDF).toHaveBeenCalledTimes(1);
    expect(generatePDF).toHaveBeenCalledWith({
      html: expect.stringContaining('<html>'),
      fileName: 'compliance_guest-1_2026-10-05',
    });
    expect((generatePDF as jest.Mock).mock.calls[0][0]).not.toHaveProperty('directory');
  });

  it('is unavailable on iOS and refuses without generating anything', async () => {
    setOS('ios');

    expect(isPDFExportAvailable()).toBe(false);
    await expect(exportWeeklyReportPDF(guest, stats, '2026-10-05', rules, disclosure)).rejects.toThrow(
      'PDF export is temporarily unavailable on iOS',
    );
    expect(generatePDF).not.toHaveBeenCalled();
  });
});
