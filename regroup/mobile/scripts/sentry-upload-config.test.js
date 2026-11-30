const path = require('path');
const { sentryUploadProblems, parseProperties } = require('./sentry-upload-config');

const ROOT = '/repo/regroup/mobile';
const FULL = 'defaults.url=https://sentry.io/\ndefaults.org=regroup\ndefaults.project=mobile\nauth.token=sntrys_x\n';

/** A readFile over an in-memory tree keyed by path relative to ROOT. */
function files(tree) {
  return (file) => {
    const rel = path.relative(ROOT, file);
    return Object.prototype.hasOwnProperty.call(tree, rel) ? tree[rel] : null;
  };
}

function check(env, tree = {}) {
  return sentryUploadProblems({ env, readFile: files(tree), root: ROOT });
}

describe('sentryUploadProblems (S11, AO-U8)', () => {
  it('fails both platforms with no properties files and no variables', () => {
    const { problems } = check({});
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('for ios');
    expect(problems[1]).toContain('for android');
  });

  it('is not satisfied by SENTRY_AUTH_TOKEN alone', () => {
    expect(check({ SENTRY_AUTH_TOKEN: 'sntrys_x' }).problems).toHaveLength(2);
  });

  it('passes with SENTRY_ORG, SENTRY_PROJECT and SENTRY_AUTH_TOKEN set, without files', () => {
    expect(
      check({ SENTRY_ORG: 'regroup', SENTRY_PROJECT: 'mobile', SENTRY_AUTH_TOKEN: 'sntrys_x' }),
    ).toEqual({ problems: [], notes: [] });
  });

  it('passes with complete properties files for both platforms', () => {
    expect(check({}, { 'ios/sentry.properties': FULL, 'android/sentry.properties': FULL })).toEqual({
      problems: [],
      notes: [],
    });
  });

  it('names the platform whose file is missing', () => {
    const { problems } = check({}, { 'ios/sentry.properties': FULL });
    expect(problems).toEqual([expect.stringContaining('for android')]);
  });

  it('accepts a file without auth.token when SENTRY_AUTH_TOKEN is exported', () => {
    const noToken = 'defaults.org=regroup\ndefaults.project=mobile\n';
    const tree = { 'ios/sentry.properties': noToken, 'android/sentry.properties': noToken };
    expect(check({ SENTRY_AUTH_TOKEN: 'sntrys_x' }, tree).problems).toEqual([]);
    expect(check({}, tree).problems).toEqual([
      'ios/sentry.properties is missing auth.token (or SENTRY_AUTH_TOKEN)',
      'android/sentry.properties is missing auth.token (or SENTRY_AUTH_TOKEN)',
    ]);
  });

  it('never prints a value', () => {
    const tree = { 'ios/sentry.properties': 'auth.token=sntrys_secret\n' };
    const text = JSON.stringify(check({}, tree));
    expect(text).not.toContain('sntrys_secret');
  });

  it('treats SENTRY_DISABLE_AUTO_UPLOAD=true as an explicit opt-out, with a note', () => {
    const { problems, notes } = check({ SENTRY_DISABLE_AUTO_UPLOAD: 'true' });
    expect(problems).toEqual([]);
    expect(notes[0]).toContain('unsymbolicated');
  });

  it('parses .properties comments and separators', () => {
    expect(parseProperties('# c\n! c\na=1\nb : 2\n\nc=x=y\n')).toEqual({ a: '1', b: '2', c: 'x=y' });
  });
});
