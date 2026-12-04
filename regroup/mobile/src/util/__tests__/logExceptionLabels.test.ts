/**
 * A tripwire, not a proof (S15, owner 2026-12-02). The real control is the
 * Sentry scrubber (src/config/sentryPrivacy.ts and sentryScrub.ts), which
 * rebuilds every JS event from an allowlist and redacts emails, phones, tokens
 * and URL queries. It cannot recognise a name, so this test catches the usual
 * ways a name gets into free text: a logException label, any Error built in
 * app code (every text argument), text or a `.message`/`.name`-style property
 * passed as the error, direct Sentry calls, and Sentry imports outside the
 * config and logging modules. Interpolation is allowed only for the values
 * listed below, keyed by file and function. What the scan reads and refuses:
 * ./logLabelScan.ts.
 *
 * Not covered: it cannot see types, so a plain variable passed as the error is
 * assumed to be an error value, and an UPPER_CASE identifier is assumed to be
 * a fixed constant; strings thrown or rejected without an Error are not
 * checked.
 *
 * LOG_LABEL_SCAN_ROOT points the scan at another copy of the app (used to
 * prove the test fails on a planted bad call); it defaults to this app.
 */
import * as fs from 'fs';
import * as path from 'path';
import { scanSource, type Allowlist, type MessageHelpers } from './logLabelScan';

const APP_ROOT = process.env.LOG_LABEL_SCAN_ROOT ?? path.resolve(__dirname, '../../..');

/**
 * Interpolations allowed, as exact expression text, per file and enclosing
 * function: step names from a fixed set, opaque ids (house ids are hashes, kept
 * readable as #351's scrubber keeps ids), counts, and error codes or class
 * names. Never a person's data or another error's message.
 */
const ALLOWLIST: Allowlist = {
  // A step name: submitOrgSetup passes `step` only literals.
  'src/screens/SetupWizards/submitOrgSetup.ts#step': ['name'],
  // WebBillingPage: 'pricing' | 'my-account'.
  'src/services/webBilling.ts#openWebBilling': ['page'],
  // A URL's host, never its path or query.
  'src/screens/RentPayment/PaymentWebView.tsx#PaymentWebView': ['host'],
  // Counts only; the addresses stay on the device.
  'src/screens/Profile/GuestInvites.tsx#GuestInvites': ['unsent.length', 'emails.length'],
  // The house id and the Firebase error code.
  'src/screens/HouseSettings/AdminManagement.tsx#AdminManagement': [
    'house.id',
    'typeof code === "string" ? code : "unknown"',
  ],
  // An application id (house and uid hash); the message itself is fixed.
  'src/services/applications.ts#submitApplication': ['appId'],
  // REQUIRED_HEADERS names and counts, shown to the importer.
  'src/services/guestImport.ts#parseGuestCsvReport': [
    "missingHeaders.join(', ')",
    'plural',
    'count',
    'MAX_IMPORT_ROWS',
  ],
  // House id, invitation role and the Firebase error code.
  'src/services/setup-wizard-invites.ts#sendAllInvites': ['houseId', 'role', 'errorCode(result.reason)'],
  // House id, the upload stage, and the error's code and class name.
  'src/services/setup-wizard-photos.ts#fail': [
    'houseId',
    'stage',
    "String(code ?? 'unknown')",
    "String(name ?? '')",
  ],
  // e2e launch arguments (port settings), e2e builds only.
  'src/config/firebase-emulator.ts#parsePort': ['name', 'JSON.stringify(raw)'],
  // Local constants holding fixed text.
  'src/hooks/useBaseActivityScreen.ts#useBaseActivityScreen': ['stillLoading'],
  'src/hooks/useHouseSetupWizard.ts#useHouseSetupWizard': ['message'],
  // One of four fixed messages chosen above.
  'src/services/errors/storage.tsx#handleError': ['errorMessage'],
  // A guest doc id (a Firestore auto-id from createGuestId, not the Auth uid)
  // and a money field's name (rentOwed, choreFees).
  'src/services/guest.tsx#updateGuest': ['updatedGuest.id', 'field'],
  // One of three fixed step names (the ReleaseStep type).
  'src/services/pushTokenRelease.ts#bestEffort': ['step'],
  // Issue and house ids.
  'src/services/issues.ts#updateIssueStatus': ['issueId', '_house.id'],
  // An amount in cents, with no name or account.
  'src/services/payments.ts#createRentPaymentIntent': ['amountInCents'],
  'src/services/payments.ts#recordManualPayment': ['amountInCents'],
  // createHouses' failed-precondition text (fixed) or its invalid-argument
  // text, the first Zod issue for the house input, which can quote a submitted
  // house field value but no person's details.
  'src/services/setup-wizard-errors.ts#toCreateHousesError': ['serverMessage'],
  // The email validator's fixed messages.
  'src/services/users.tsx#signInWithEmail': ['emailValidation.error'],
  'src/services/users.tsx#sendForgotPasswordEmail': ['emailValidation.error'],
  // Message helpers (MESSAGE_HELPERS): each call's text is checked instead.
  'src/services/activity.ts#failure': ['message'],
  'src/services/guest.tsx#dischargeError': ['message'],
  'src/services/setup-wizard-errors.ts#withCause': ['message'],
  'src/services/users.tsx#rateLimitError': ['message'],
  'src/services/users.tsx#invalidEmailError': ['message'],
  // House ids (hashes), counts and the error's class name.
  'src/services/setup-wizard.ts#initializeHouses': [
    'houseIds.join(",")',
    'serverIds',
    'sent.sent',
    'sent.failed',
    'failures.length',
    '(error as Error)?.name',
  ],
};

const MESSAGE_HELPERS: MessageHelpers = {
  'src/services/activity.ts': ['failure'],
  'src/services/guest.tsx': ['dischargeError'],
  'src/services/setup-wizard-errors.ts': ['withCause'],
  'src/services/users.tsx': ['rateLimitError', 'invalidEmailError'],
};

/** App code shipped in the bundle; tests, mocks, native and tooling dirs are skipped. */
const SKIP_DIRS = new Set([
  'node_modules',
  '__tests__',
  '__mocks__',
  '_archive',
  '_legacy',
  'android',
  'ios',
  'e2e',
  'maestro',
  'scripts',
  'docs',
  'firebase',
  'fastlane',
  'artifacts',
  'assets',
  'patches',
  'prompts',
  'coverage',
  // Integration-test support (src/integration), never bundled.
  'integration',
]);
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const NOT_APP = /(\.test\.|\.d\.ts$|^jest\.|^babel\.config|^metro\.config|^react-native\.config|\.config\.js$)/;

function appFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIP_DIRS.has(entry.name) || entry.name.startsWith('.') ? [] : appFiles(full);
    }
    return CODE.test(entry.name) && !NOT_APP.test(entry.name) ? [full] : [];
  });
}

const rel = (file: string) => path.relative(APP_ROOT, file).split(path.sep).join('/');

describe('free text sent to Sentry', () => {
  const used = new Set<string>();
  const files = appFiles(APP_ROOT);
  const violations = files.flatMap((file) =>
    scanSource(rel(file), fs.readFileSync(file, 'utf8'), ALLOWLIST, MESSAGE_HELPERS, used),
  );

  it('is fixed everywhere in the app', () => {
    expect(files.map(rel)).toEqual(expect.arrayContaining(['App.tsx', 'index.js', 'firebase-setup.ts']));
    expect(files.length).toBeGreaterThan(100);
    expect(violations).toEqual([]);
  });

  it('has no allowlist entry that nothing uses', () => {
    const listed = Object.entries(ALLOWLIST).flatMap(([key, texts]) => texts.map((t) => `${key}|${t}`));
    expect(listed.filter((entry) => !used.has(entry))).toEqual([]);
  });
});

describe('the scan', () => {
  const scan = (code: string, file = 'src/x.ts', allow: Allowlist = {}) =>
    scanSource(file, `import { logException } from '../util/logging';\n${code}`, allow).map((v) => v.why);

  it('accepts literal labels, literal concatenation and a choice of literals', () => {
    expect(scan(`logException(e, 'Failed to save'); logException(e, \`plain\`);`)).toEqual([]);
    expect(scan(`logException(new Error('a ' + 'b'));`)).toEqual([]);
    expect(scan(`logException(e, ok ? 'a' : 'b'); logException(res.reason);`)).toEqual([]);
  });

  it('refuses a label that interpolates, concatenates or is a variable', () => {
    expect(scan('logException(e, `Failed for ${guest.firstName}`);')).toHaveLength(1);
    expect(scan(`logException(e, 'Failed for ' + user.email);`)).toHaveLength(1);
    expect(scan(`logException(e, label); logException(e, describe(guest));`)).toHaveLength(2);
    expect(scan(`logException(e, ok ? 'a' : user.email);`)).toHaveLength(1);
  });

  it('checks every Error built, wherever it is logged or thrown', () => {
    expect(scan('const err = new Error(`no guest ${guest.name}`); logException(err);')).toHaveLength(1);
    expect(scan('throw new Error(`no guest ${guest.name}`);')).toHaveLength(1);
    expect(scan('logException(Error(`x ${guest.name}`));')).toHaveLength(1);
    expect(scan('throw new PaymentError(`card of ${user.email}`);')).toHaveLength(1);
    expect(scan(`logException(new Error(copy.copyError), 'keepLocalCopy');`)).toHaveLength(1);
  });

  it('refuses free text passed as the error', () => {
    expect(scan('logException(`removeGuest ${guest.name}`);')).toHaveLength(1);
    expect(scan('logException({ message: guest.name });')).toHaveLength(1);
    expect(scan('logException(toError(guest));')).toHaveLength(1);
    expect(scan('logException(e instanceof Error ? e : new Error(`x ${guest.name}`));')).toHaveLength(1);
  });

  it("refuses a text property as the error: .message, .name, .email", () => {
    expect(scan('logException(error.message);')).toHaveLength(1);
    expect(scan('logException(guest.name); logException(user.email);')).toHaveLength(2);
    expect(scan('logException(result.reason); logException(err);')).toEqual([]);
  });

  it('checks every text argument of an Error constructor', () => {
    expect(scan('throw new AggregateError(errs, `failed for ${guest.name}`);')).toHaveLength(1);
    expect(scan('throw new FirebaseError(code, message);')).toHaveLength(2);
    expect(scan(`throw new Error('Failed', { cause: error });`)).toEqual([]);
  });

  it('refuses a Sentry import outside the config and logging modules', () => {
    expect(scanSource('src/a.ts', "import { captureException as ce } from '@sentry/react-native';", {})).toHaveLength(1);
    expect(scanSource('src/a.ts', "const S = require('@sentry/react-native');", {})).toHaveLength(1);
    expect(scanSource('src/util/logging.ts', "import * as Sentry from '@sentry/react-native';", {})).toEqual([]);
  });

  it('refuses spreads, aliases and element access', () => {
    expect(scan('logException(...args);')).toHaveLength(1);
    expect(scan('const lg = logException; lg(e, `x ${user.email}`);')).toHaveLength(1);
    expect(scan(`L['logException'](e);`)).toHaveLength(1);
  });

  it('follows renamed imports and namespace calls', () => {
    const renamed = `import { logException as log } from '../util/logging';\nlog(e, \`x \${user.email}\`);`;
    expect(scanSource('src/y.ts', renamed, {})).toHaveLength(1);
    expect(scan('logging.logException(e, `x ${user.email}`);')).toHaveLength(1);
  });

  it('checks direct Sentry calls outside src/util/logging.ts', () => {
    expect(scan('Sentry.captureMessage(`x ${user.email}`);')).toHaveLength(1);
    expect(scan(`Sentry.captureMessage('fixed', { tags: { reason: 'r' } });`)).toEqual([]);
    expect(scan('Sentry.captureException(err, `x ${user.email}`);')).toHaveLength(1);
    expect(scan(`Sentry.setUser({ email }); Sentry.setTag('k', v);`)).toHaveLength(2);
    expect(scan(`Sentry.setTag('k', v);`, 'src/util/logging.ts')).toEqual([]);
  });

  it('treats UPPER_CASE constants and a fixed fallback as fixed', () => {
    expect(scan('throw new Error(NOT_ALLOWED);')).toEqual([]);
    expect(scan(`throw new Error(serverText || 'Try again');`)).toHaveLength(1);
    expect(scan(`throw new Error(serverText || 'Try again');`, 'src/x.ts', { 'src/x.ts#<module>': ['serverText'] })).toEqual([]);
  });

  it("checks the text passed to a listed message helper at every call", () => {
    const helpers = { 'src/h.ts': ['failure'] };
    const code = "import { logException } from '../util/logging';\nthrow failure(`x ${guest.name}`, e);";
    expect(scanSource('src/h.ts', code, {}, helpers)).toHaveLength(1);
    expect(scanSource('src/h.ts', "throw failure('Failed to save', e);", {}, helpers)).toEqual([]);
  });

  it('allows a listed value only in its own file and function', () => {
    const allow = { 'src/s.ts#step': ['name'] };
    const inStep = 'const step = (name: string) => logException(e, `OrgSetup: ${name} failed`);';
    expect(scan(inStep, 'src/s.ts', allow)).toEqual([]);
    expect(scan(inStep.replace('step', 'other'), 'src/s.ts', allow)).toHaveLength(1);
    expect(scan(inStep, 'src/t.ts', allow)).toHaveLength(1);
    expect(scan('const step = (name: string) => logException(e, `x ${guest}`);', 'src/s.ts', allow)).toHaveLength(1);
  });

  it('parses each file by its extension and refuses a file it cannot parse', () => {
    expect(scanSource('src/c.ts', 'const v = <any>guest; logException(e, `x ${v}`);', {})).toHaveLength(1);
    expect(scanSource('src/c.tsx', 'const v = <any>guest;', {})[0].why).toMatch(/does not parse/);
    expect(scanSource('src/c.jsx', 'logException(e, `x ${v}`);', {})).toHaveLength(1);
  });
});
