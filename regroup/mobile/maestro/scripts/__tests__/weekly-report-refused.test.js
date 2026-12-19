const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(
  path.join(__dirname, '../maestro-js/weekly-report-refused.js'),
  'utf8',
);
const SIGN_IN =
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e';
const CALLABLE = 'http://127.0.0.1:5001/demo-regroup-e2e/us-central1/recordWeeklyReportExport';

// Runs the script the way Maestro does: env vars and http/json/output as globals.
function run(responses) {
  const posts = [];
  const output = {};
  vm.runInNewContext(SCRIPT, {
    EMAIL: 'test-peer-leader@rats-e2e.com',
    PASSWORD: 'pw',
    HOUSE_ID: 'test-house-123',
    GUEST_ID: 'guest-a',
    RECIPIENT: 'E2E peer leader refusal',
    output,
    json: JSON.parse,
    http: {
      post: (url, req) => {
        posts.push({ url, req, body: JSON.parse(req.body) });
        const res = responses[url];
        return { ok: res.status === 200, status: res.status, body: JSON.stringify(res.body) };
      },
    },
  });
  return { posts, output };
}

const signedIn = { status: 200, body: { idToken: 'token-1' } };

describe('weekly-report-refused.js', () => {
  it('signs in as EMAIL on the Auth emulator, then calls the callable with that token', () => {
    const { posts } = run({
      [SIGN_IN]: signedIn,
      [CALLABLE]: { status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'x' } } },
    });
    expect(posts.map((p) => p.url)).toEqual([SIGN_IN, CALLABLE]);
    expect(posts[0].body).toEqual({
      email: 'test-peer-leader@rats-e2e.com',
      password: 'pw',
      returnSecureToken: true,
    });
    expect(posts[1].req.headers.Authorization).toBe('Bearer token-1');
  });

  it('sends a valid request, so only the caller can be the reason for a refusal', () => {
    const { posts } = run({
      [SIGN_IN]: signedIn,
      [CALLABLE]: { status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'x' } } },
    });
    const { data } = posts[1].body;
    expect(data).toEqual({
      houseId: 'test-house-123',
      guestId: 'guest-a',
      weekStart: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      recipient: 'E2E peer leader refusal',
      purpose: expect.any(String),
    });
    // Today in UTC: inside the callable's range (no more than a day ahead).
    expect(data.weekStart).toBe(new Date().toISOString().slice(0, 10));
    expect(data.purpose.trim().length).toBeGreaterThan(0);
  });

  it("reports the callable's error status and message", () => {
    const { output } = run({
      [SIGN_IN]: signedIn,
      [CALLABLE]: {
        status: 403,
        body: { error: { status: 'PERMISSION_DENIED', message: 'Only owners' } },
      },
    });
    expect(output).toEqual({
      signedIn: true,
      refusalStatus: 'PERMISSION_DENIED',
      refusalMessage: 'Only owners',
    });
  });

  it('reports OK when the callable records the export instead of refusing it', () => {
    const { output } = run({
      [SIGN_IN]: signedIn,
      [CALLABLE]: { status: 200, body: { result: { exportId: 'e1', notice: 'n' } } },
    });
    expect(output.refusalStatus).toBe('OK');
  });

  it('reports a failed sign-in, so the flow cannot read a refusal of no one as a pass', () => {
    const { output } = run({
      [SIGN_IN]: { status: 400, body: { error: { message: 'INVALID_PASSWORD' } } },
      [CALLABLE]: {
        status: 401,
        body: { error: { status: 'UNAUTHENTICATED', message: 'Login required' } },
      },
    });
    expect(output.signedIn).toBe(false);
  });
});
