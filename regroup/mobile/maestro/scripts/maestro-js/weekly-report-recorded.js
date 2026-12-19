// Maestro runScript (host side): the server's record of a weekly compliance
// report export (recordWeeklyReportExport, owner decision 2026-12-15). Finds
// complianceExports docs whose recipient is RECIPIENT (each flow types its own),
// and reads the resident's accounting-of-disclosures entry,
// complianceDisclosures/{exportId}_{residentId}. Both are server-only, so this
// reads as the emulator owner. Emulator only: demo-regroup-e2e on 127.0.0.1.
// env: RECIPIENT. Sets output.weeklyReportCount, output.weeklyReportKind,
// output.weeklyReportHouseId, output.weeklyReportResidentId,
// output.weeklyReportCallerRole, output.weeklyReportPurpose and
// output.disclosureRecorded (the first record's entry exists, is a weekly
// report's, and names its resident).
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-regroup-e2e/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const res = http.post(DOCS + ':runQuery', {
  headers: OWNER,
  body: JSON.stringify({
    structuredQuery: {
      from: [{ collectionId: 'complianceExports' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'recipient' },
          op: 'EQUAL',
          value: { stringValue: RECIPIENT },
        },
      },
    },
  }),
});
const docs = (json(res.body) || []).filter(function (r) {
  return r.document;
});
const first = docs.length ? docs[0].document : null;
const fields = first ? first.fields || {} : {};
const text = function (f, key) {
  return f[key] && typeof f[key].stringValue === 'string' ? f[key].stringValue : '';
};

let disclosureRecorded = false;
if (first) {
  const exportId = first.name.split('/').pop();
  const residentId = text(fields, 'residentId');
  const entry = http.get(DOCS + '/complianceDisclosures/' + exportId + '_' + residentId, {
    headers: OWNER,
  });
  if (entry.status === 200) {
    const e = (json(entry.body) || {}).fields || {};
    disclosureRecorded =
      text(e, 'kind') === 'weeklyReport' &&
      text(e, 'guestId') === residentId &&
      text(e, 'exportId') === exportId;
  }
}

output.weeklyReportCount = docs.length;
output.weeklyReportKind = text(fields, 'kind');
output.weeklyReportHouseId = text(fields, 'houseId');
output.weeklyReportResidentId = text(fields, 'residentId');
output.weeklyReportCallerRole = text(fields, 'callerRole');
output.weeklyReportPurpose = text(fields, 'purpose');
output.disclosureRecorded = disclosureRecorded;
