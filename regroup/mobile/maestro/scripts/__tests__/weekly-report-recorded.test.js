const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(
  path.join(__dirname, '../maestro-js/weekly-report-recorded.js'),
  'utf8',
);
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-regroup-e2e/databases/(default)/documents';

const exportRow = (id, fields) => ({
  document: {
    name: `projects/demo-regroup-e2e/databases/(default)/documents/complianceExports/${id}`,
    fields,
  },
});
const str = (s) => ({ stringValue: s });
const RECORD = {
  kind: str('weeklyReport'),
  houseId: str('test-house-123'),
  residentId: str('guest-a'),
  callerRole: str('owner'),
  recipient: str('E2E County Drug Court'),
  purpose: str('E2E weekly check-in'),
  format: str('pdf'),
};

// Runs the script the way Maestro does: env vars and http/json/output as globals.
function run(rows, disclosure = { status: 404, body: '{}' }) {
  const calls = [];
  const output = {};
  vm.runInNewContext(SCRIPT, {
    RECIPIENT: 'E2E County Drug Court',
    output,
    json: JSON.parse,
    http: {
      post: (url, req) => {
        calls.push({ method: 'POST', url, req, body: JSON.parse(req.body) });
        return { ok: true, status: 200, body: JSON.stringify(rows) };
      },
      get: (url, req) => {
        calls.push({ method: 'GET', url, req });
        return { ok: disclosure.status === 200, ...disclosure };
      },
    },
  });
  return { calls, output };
}

describe('weekly-report-recorded.js', () => {
  it("queries the server's export records by the recipient the flow typed, as the emulator owner", () => {
    const { calls } = run([]);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(`${DOCS}:runQuery`);
    expect(calls[0].req.headers.Authorization).toBe('Bearer owner');
    expect(calls[0].body.structuredQuery).toEqual({
      from: [{ collectionId: 'complianceExports' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'recipient' },
          op: 'EQUAL',
          value: { stringValue: 'E2E County Drug Court' },
        },
      },
    });
  });

  it("reports the record's fields and reads the resident's disclosure entry by export and guest", () => {
    const { calls, output } = run([exportRow('exp1', RECORD)], {
      status: 200,
      body: JSON.stringify({
        fields: { kind: str('weeklyReport'), guestId: str('guest-a'), exportId: str('exp1') },
      }),
    });
    expect(calls[1]).toMatchObject({
      method: 'GET',
      url: `${DOCS}/complianceDisclosures/exp1_guest-a`,
    });
    expect(calls[1].req.headers.Authorization).toBe('Bearer owner');
    expect(output).toEqual({
      weeklyReportCount: 1,
      weeklyReportKind: 'weeklyReport',
      weeklyReportHouseId: 'test-house-123',
      weeklyReportResidentId: 'guest-a',
      weeklyReportCallerRole: 'owner',
      weeklyReportPurpose: 'E2E weekly check-in',
      disclosureRecorded: true,
    });
  });

  it('reports no record, and reads no disclosure, when the export was never recorded', () => {
    // runQuery answers a no-match query with one row holding only readTime.
    const { calls, output } = run([{ readTime: '2026-12-18T00:00:00Z' }]);
    expect(calls).toHaveLength(1);
    expect(output).toEqual({
      weeklyReportCount: 0,
      weeklyReportKind: '',
      weeklyReportHouseId: '',
      weeklyReportResidentId: '',
      weeklyReportCallerRole: '',
      weeklyReportPurpose: '',
      disclosureRecorded: false,
    });
  });

  it('reports the disclosure missing when its entry does not exist', () => {
    const { output } = run([exportRow('exp1', RECORD)], { status: 404, body: '{}' });
    expect(output.weeklyReportCount).toBe(1);
    expect(output.disclosureRecorded).toBe(false);
  });

  it("does not count another kind's entry as the weekly report's disclosure", () => {
    const { output } = run([exportRow('exp1', RECORD)], {
      status: 200,
      body: JSON.stringify({ fields: { guestId: str('guest-a'), exportId: str('exp1') } }),
    });
    expect(output.disclosureRecorded).toBe(false);
  });

  it('counts every matching record, so a double export shows', () => {
    const { output } = run([exportRow('exp1', RECORD), exportRow('exp2', RECORD)]);
    expect(output.weeklyReportCount).toBe(2);
  });
});
