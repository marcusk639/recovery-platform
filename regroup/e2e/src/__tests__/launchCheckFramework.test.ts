import {
  fail,
  formatReport,
  info,
  pass,
  redact,
  runChecks,
  skip,
  type Check,
} from '../preflight/checks';
import { parseArgs, runGroups, type Group } from '../launchcheck/groups';

const check = (name: string, result: ReturnType<typeof pass>): Check => ({
  name,
  run: async () => result,
});

describe('SKIP and INFO results', () => {
  it('never fail a report, and are labelled SKIP and INFO', async () => {
    const report = await runChecks([
      check('a', pass('ok')),
      check('b', skip('no key')),
      check('c', info('closed')),
    ]);
    expect(report.ok).toBe(true);
    expect(report.results[1]).toMatchObject({ name: 'b', ok: true, skipped: true });
    expect(report.results[2]).toMatchObject({ name: 'c', ok: true, info: true });
    const text = formatReport(report, 'launch:check');
    expect(text).toMatch(/^launch:check OK: 2 checks passed, 1 skipped/);
    expect(text).toMatch(/SKIP\s+b\s+no key/);
    expect(text).toMatch(/INFO\s+c\s+closed/);
    expect(text).toMatch(/PASS\s+a\s+ok/);
  });

  it('a failure still fails the report and the verdict counts skips', async () => {
    const report = await runChecks([check('a', fail('broken')), check('b', skip('no key'))]);
    expect(report.ok).toBe(false);
    expect(formatReport(report, 'launch:check')).toMatch(
      /FAILED: 1 of 2 checks failed \(1 skipped\)/,
    );
  });

  it('keeps the preflight wording when nothing is skipped', async () => {
    expect(formatReport(await runChecks([check('a', pass('ok'))]))).toMatch(
      /^preflight OK: all 1 checks passed/,
    );
  });
});

describe('redaction', () => {
  it('removes Google access tokens and Sentry tokens by shape', () => {
    const text = redact('token ya29.a0AfB_byC-123.x and sntrys_eyJpYXQiOjE3+/= and sntryu_abc123');
    expect(text).not.toMatch(/ya29\.a0/);
    expect(text).not.toMatch(/sntrys_eyJ/);
    expect(text).not.toMatch(/sntryu_abc/);
  });

  it('runChecks redacts the secrets it is handed, whatever their shape', async () => {
    const report = await runChecks(
      [check('a', fail('bearer opaque-token-xyz was refused'))],
      ['opaque-token-xyz'],
    );
    expect(report.results[0].detail).toBe('bearer [redacted] was refused');
  });
});

describe('runGroups', () => {
  const group = (name: Group['name'], prepared: Awaited<ReturnType<Group['prepare']>>): Group => ({
    name,
    prepare: async () => prepared,
  });

  it('turns a group without its credential into one SKIP line', async () => {
    const report = await runGroups([
      group('stripe', { skip: 'STRIPE_LAUNCHCHECK_KEY is not set' }),
    ]);
    expect(report.ok).toBe(true);
    expect(report.results).toEqual([
      {
        name: '[stripe] all checks',
        ok: true,
        skipped: true,
        detail: 'STRIPE_LAUNCHCHECK_KEY is not set',
      },
    ]);
  });

  it('prefixes check names with the group, runs only --only groups, and redacts group secrets', async () => {
    const report = await runGroups(
      [
        group('gcp', {
          checks: [check('rules', fail('token tok-123 rejected'))],
          secrets: ['tok-123'],
        }),
        group('http', { checks: [check('routes', pass('200'))] }),
      ],
      ['gcp'],
    );
    expect(report.results.map((r) => r.name)).toEqual(['[gcp] rules']);
    expect(report.results[0].detail).toBe('token [redacted] rejected');
    expect(report.ok).toBe(false);
  });

  it('skips a group whose preparation throws, and still runs the rest', async () => {
    const report = await runGroups([
      { name: 'gcp', prepare: async () => Promise.reject(new Error('boom')) },
      group('http', { checks: [check('routes', pass('200'))] }),
    ]);
    expect(report.results[0]).toMatchObject({ skipped: true, detail: 'could not start: boom' });
    expect(report.results[1]).toMatchObject({ name: '[http] routes', ok: true });
  });
});

describe('parseArgs', () => {
  const projects = ['phoenix-cleanhouse', 'regroup-e2e'];

  it('defaults to production, all groups, text output', () => {
    expect(parseArgs([], projects)).toEqual({ project: 'phoenix-cleanhouse', json: false });
  });

  it('reads --project, --only (both spellings) and --json', () => {
    expect(parseArgs(['--project', 'regroup-e2e', '--only=gcp,http', '--json'], projects)).toEqual({
      project: 'regroup-e2e',
      only: ['gcp', 'http'],
      json: true,
    });
  });

  it('refuses unknown groups, projects and flags', () => {
    expect(() => parseArgs(['--only', 'gcp,dns'], projects)).toThrow(
      /--only takes gcp,http,stripe,sentry/,
    );
    expect(() => parseArgs(['--project', 'homegroups'], projects)).toThrow(
      /--project must be one of/,
    );
    expect(() => parseArgs(['--verbose'], projects)).toThrow(/unknown argument/);
    expect(() => parseArgs(['--project'], projects)).toThrow(/needs a value/);
  });
});
