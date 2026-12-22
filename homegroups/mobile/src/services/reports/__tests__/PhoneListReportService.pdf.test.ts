/**
 * Report PDFs go through react-native-html-to-pdf. 1.x (RN 0.88 upgrade, Task 5) replaced the
 * default export's convert() with a named generatePDF() taking the same options. This pins the
 * options a report service passes and how it reads the result, on the 1.x API.
 */
jest.mock('react-native-html-to-pdf', () => ({
  generatePDF: jest.fn(),
}));

import {generatePDF} from 'react-native-html-to-pdf';
import {PhoneListReportService} from '../PhoneListReportService';

const members = [
  {name: 'Pat', phoneNumber: '555-0100', email: 'pat@example.test'},
] as any;

beforeEach(() => {
  jest.clearAllMocks();
});

it('passes the report html, a dated file name and the Documents directory on iOS', async () => {
  (generatePDF as jest.Mock).mockResolvedValueOnce({
    filePath: '/docs/list.pdf',
  });

  const filePath = await PhoneListReportService.generatePDF(
    members,
    'Tuesday Night',
  );

  expect(generatePDF).toHaveBeenCalledTimes(1);
  const options = (generatePDF as jest.Mock).mock.calls[0][0];
  expect(options.html).toContain('Tuesday Night');
  expect(options.fileName).toMatch(
    /^Tuesday_Night_Phone_List_\d{4}-\d{2}-\d{2}$/,
  );
  expect(options.directory).toBe('Documents');
  expect(filePath).toBe('/docs/list.pdf');
});

it('fails when no file path comes back', async () => {
  (generatePDF as jest.Mock).mockResolvedValueOnce({});

  await expect(
    PhoneListReportService.generatePDF(members, 'Tuesday Night'),
  ).rejects.toThrow('Failed to generate PDF');
});
