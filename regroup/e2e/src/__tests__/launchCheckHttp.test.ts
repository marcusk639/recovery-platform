import {
  appLinksCheck,
  assetlinksFingerprintCheck,
  dmarcCheck,
  httpGroup,
  privacyPolicyCheck,
  ROUTES,
  routesCheck,
} from '../launchcheck/http';
import { execFrom, ok } from './helpers/preflightFixtures';
import { fakeFetch, PROD, response, STAGING } from './helpers/launchCheckFixtures';

const O = 'https://regroup-app.com';

describe('routes', () => {
  it('passes when every route answers 200', async () => {
    const f = fakeFetch(
      Object.fromEntries(ROUTES.map((r) => [`${O}${r}`, response(200, '<html>')])),
    );
    expect(await routesCheck(f, O).run()).toMatchObject({
      ok: true,
      detail: `${ROUTES.length} routes 200 at ${O}`,
    });
  });

  it('fails naming each route that is not a plain 200 (a redirect counts)', async () => {
    const table = Object.fromEntries(ROUTES.map((r) => [`${O}${r}`, response(200, '')]));
    table[`${O}/invite`] = response(301, '');
    delete table[`${O}/delete-account`];
    const r = await routesCheck(fakeFetch(table), O).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/\/invite 301, \/delete-account 404/);
  });
});

describe('app links', () => {
  it('passes when check-app-links.mjs exits 0', async () => {
    const exec = execFrom({
      node: ok('OK   https://regroup-app.com/.well-known/assetlinks.json status=200'),
    });
    expect((await appLinksCheck(exec, O, 'phoenix-cleanhouse').run()).ok).toBe(true);
  });

  it('fails with the script FAIL lines, dropping its OK lines', async () => {
    const out =
      'OK   a status=200\nFAIL b status=404\n       status 404, expected 200 with no redirect';
    const r = await appLinksCheck(
      execFrom({ node: { code: 1, stdout: out, stderr: '' } }),
      O,
      'phoenix-cleanhouse',
    ).run();
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/^FAIL b status=404 \| status 404/);
    expect(r.detail).not.toMatch(/OK {3}a/);
  });

  const assetlinks = (body: string) =>
    fakeFetch({ [`${O}/.well-known/assetlinks.json`]: response(200, body) });
  const SHA = Array.from({ length: 32 }, () => 'AB').join(':');

  it('B5 passes when a SHA-256 fingerprint is served', async () => {
    const body = JSON.stringify([
      { target: { package_name: 'com.regroup.app', sha256_cert_fingerprints: [SHA] } },
    ]);
    expect((await assetlinksFingerprintCheck(assetlinks(body), O).run()).ok).toBe(true);
  });

  it('B5 fails on [] and on the placeholder, naming the owner task', async () => {
    const empty = await assetlinksFingerprintCheck(assetlinks('[]'), O).run();
    expect(empty).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/\(\[\]\)\. Owner task B5/),
    });
    const placeholder = JSON.stringify([
      { target: { sha256_cert_fingerprints: ['<OWNER: Play app-signing SHA-256>'] } },
    ]);
    expect((await assetlinksFingerprintCheck(assetlinks(placeholder), O).run()).ok).toBe(false);
  });
});

describe('privacy policy (B3)', () => {
  const shell =
    '<app-root></app-root><script src="runtime-es2015.1.js"></script><script src="main-es2015.2.js"></script>';
  const site = (main: string, html = shell) =>
    fakeFetch({
      [`${O}/privacy-policy`]: response(200, html),
      [`${O}/runtime-es2015.1.js`]: response(200, 'runtime'),
      [`${O}/main-es2015.2.js`]: response(200, main),
    });

  it('fails when the client bundle still carries the draft notice', async () => {
    const r = await privacyPolicyCheck(
      site('<h1>Privacy Policy</h1><em>This document is a working draft for legal review.</em>'),
      O,
    ).run();
    expect(r).toMatchObject({
      ok: false,
      detail: expect.stringMatching(
        /main-es2015.2.js says "working draft for legal review". Owner task B3/,
      ),
    });
  });

  it('fails when the server-rendered HTML carries it', async () => {
    expect((await privacyPolicyCheck(site('', 'working draft for legal review'), O).run()).ok).toBe(
      false,
    );
  });

  it('passes when the policy is found and the notice is gone', async () => {
    expect(
      await privacyPolicyCheck(site('<h1>Privacy Policy</h1><p>final</p>'), O).run(),
    ).toMatchObject({ ok: true });
  });

  it('fails rather than passes when no policy text can be found at all', async () => {
    const r = await privacyPolicyCheck(site('nothing here'), O).run();
    expect(r).toMatchObject({ ok: false, detail: expect.stringMatching(/found no policy text/) });
  });
});

describe('DMARC', () => {
  it('passes on a v=DMARC1 record, joining split TXT chunks', async () => {
    const r = await dmarcCheck(async () => [['v=DMARC1; ', 'p=none']], 'regroup-app.com').run();
    expect(r).toMatchObject({ ok: true, detail: 'v=DMARC1; p=none' });
  });

  it('fails when the name does not resolve, or holds no DMARC record', async () => {
    const notFound = Object.assign(new Error('queryTxt ENOTFOUND'), { code: 'ENOTFOUND' });
    const r = await dmarcCheck(async () => Promise.reject(notFound), 'regroup-app.com').run();
    expect(r).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/no TXT record at _dmarc.regroup-app.com \(ENOTFOUND\)/),
    });
    expect(
      (await dmarcCheck(async () => [['google-site-verification=x']], 'regroup-app.com').run()).ok,
    ).toBe(false);
  });
});

describe('http group', () => {
  it('checks the project domain and skips production-only checks on staging', async () => {
    const group = httpGroup({
      exec: execFrom({}),
      fetch: fakeFetch({}),
      resolveTxt: async () => [],
      spec: STAGING,
    });
    const prepared = await group.prepare();
    if ('skip' in prepared) throw new Error('http never skips');
    const results = await Promise.all(prepared.checks.map((c) => c.run()));
    expect(results.filter((r) => r.skipped)).toHaveLength(2);
    const prod = await httpGroup({
      exec: execFrom({}),
      fetch: fakeFetch({}),
      resolveTxt: async () => [],
      spec: PROD,
    }).prepare();
    expect('checks' in prod && prod.checks).toHaveLength(5);
  });
});
