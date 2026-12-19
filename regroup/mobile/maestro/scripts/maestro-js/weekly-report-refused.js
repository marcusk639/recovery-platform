// Maestro runScript (host side): signs in to the local Auth emulator as EMAIL
// and asks the server to record a weekly compliance report export
// (recordWeeklyReportExport) for GUEST_ID in HOUSE_ID, as the app would. The
// request is otherwise valid (this week's date, a recipient and a purpose),
// so a refusal is about the caller. Emulator only: demo-regroup-e2e on
// 127.0.0.1.
// env: EMAIL, PASSWORD, HOUSE_ID, GUEST_ID, RECIPIENT. Sets output.signedIn,
// output.refusalStatus (the callable's error status, or OK if it recorded the
// export) and output.refusalMessage.
const signIn = http.post(
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e',
  {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
  },
);
const idToken = (json(signIn.body) || {}).idToken || '';
output.signedIn = idToken.length > 0;

const call = http.post(
  'http://127.0.0.1:5001/demo-regroup-e2e/us-central1/recordWeeklyReportExport',
  {
    headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: {
        houseId: HOUSE_ID,
        guestId: GUEST_ID,
        // Today in UTC: the callable accepts a week up to a day ahead.
        weekStart: new Date().toISOString().slice(0, 10),
        recipient: RECIPIENT,
        purpose: 'E2E refusal check',
      },
    }),
  },
);
const body = json(call.body) || {};
const error = body.error || null;
output.refusalStatus = error ? error.status || String(call.status) : 'OK';
output.refusalMessage = error ? error.message || '' : '';
