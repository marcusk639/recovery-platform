import * as path from 'path';
import { fail, firstLine, pass, skip, type Check, type Exec } from '../preflight/checks';
import type { FetchLike } from './gcp/api';
import type { Group } from './groups';
import { REGROUP_DIR, RUNBOOK, type ProjectSpec } from './projects';

export const ROUTES = [
  '/',
  '/pricing',
  '/signup',
  '/login',
  '/invite',
  '/checkout-return',
  '/delete-account',
  '/privacy-policy',
];

/** B1 step 4: each web route answers 200 itself (a redirect is a failure). */
export function routesCheck(fetchImpl: FetchLike, origin: string): Check {
  return {
    name: 'B1-4 web routes answer 200',
    async run() {
      const bad: string[] = [];
      for (const route of ROUTES) {
        try {
          const res = await fetchImpl(`${origin}${route}`, { redirect: 'manual' });
          if (res.status !== 200) bad.push(`${route} ${res.status}`);
        } catch (err) {
          bad.push(`${route} fetch failed (${(err as Error).message})`);
        }
      }
      return bad.length
        ? fail(
            `${bad.join(', ')} at ${origin}. Redeploy hosting,functions:web:ssr (B1 step 4 in ${RUNBOOK})`,
          )
        : pass(`${ROUTES.length} routes 200 at ${origin}`);
    },
  };
}

/** The served AASA and assetlinks equal what generate-app-links.mjs makes from app-links.json. */
export function appLinksCheck(exec: Exec, origin: string, project: string): Check {
  const script = path.join(REGROUP_DIR, 'web', 'scripts', 'check-app-links.mjs');
  return {
    name: 'B1-4 AASA + assetlinks served as generated (check-app-links.mjs)',
    async run() {
      const r = await exec('node', [script, origin, '--project', project]);
      if (r.code === 0) return pass('all three well-known files match regroup/app-links.json');
      const lines = `${r.stdout}\n${r.stderr}`
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('OK'));
      return fail(
        `${lines.join(' | ') || `exited ${r.code}`}. Rebuild and redeploy the web (B1 step 4 in ${RUNBOOK})`,
      );
    },
  };
}

type AssetLink = { target?: { sha256_cert_fingerprints?: string[] } };
const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** B5: Android app links need the Play app-signing SHA-256 in the served assetlinks.json. */
export function assetlinksFingerprintCheck(fetchImpl: FetchLike, origin: string): Check {
  return {
    name: 'B5 assetlinks.json carries a Play SHA-256 (owner task B5)',
    async run() {
      const res = await fetchImpl(`${origin}/.well-known/assetlinks.json`, { redirect: 'manual' });
      if (res.status !== 200) return fail(`assetlinks.json answered ${res.status}`);
      let links: unknown;
      try {
        links = JSON.parse(await res.text());
      } catch {
        return fail('assetlinks.json is not JSON');
      }
      const prints = (Array.isArray(links) ? (links as AssetLink[]) : []).flatMap(
        (l) => l.target?.sha256_cert_fingerprints ?? [],
      );
      const valid = prints.filter((p) => SHA256.test(p));
      return valid.length
        ? pass(`${valid.length} SHA-256 fingerprint(s) served`)
        : fail(
            `no valid SHA-256 fingerprint served (${Array.isArray(links) && links.length === 0 ? '[]' : `${prints.length} entries`}). ` +
              `Owner task B5: put the Play app-signing SHA-256 in regroup/app-links.json, rebuild and redeploy the web (Phase 7 in ${RUNBOOK})`,
          );
    },
  };
}

const DRAFT = /working draft for legal review/i;
const POLICY_MARKER = /Privacy Policy<\/h/;

/**
 * B3: the published policy is no longer the draft. The page is client-rendered (the SSR shell
 * has no policy text), so the policy is looked for in the HTML and in its es2015 bundles.
 */
export function privacyPolicyCheck(fetchImpl: FetchLike, origin: string): Check {
  return {
    name: 'B3 privacy policy is not the legal-review draft',
    async run() {
      const page = await fetchImpl(`${origin}/privacy-policy`);
      const html = await page.text();
      const fixHint = `Owner task B3: publish the reviewed policy (Phase 6 in ${RUNBOOK})`;
      if (DRAFT.test(html))
        return fail(`the page HTML says "working draft for legal review". ${fixHint}`);
      const scripts = [...html.matchAll(/src="([^"]+-es2015\.[^"]+\.js)"/g)].map((m) => m[1]);
      let sawPolicy = POLICY_MARKER.test(html);
      for (const src of scripts) {
        const body = await (await fetchImpl(new URL(src, `${origin}/`).toString())).text();
        if (DRAFT.test(body)) {
          return fail(
            `the policy served in ${src} says "working draft for legal review". ${fixHint}`,
          );
        }
        sawPolicy ||= POLICY_MARKER.test(body);
      }
      return sawPolicy
        ? pass(`no draft notice in the page or its ${scripts.length} bundles`)
        : fail(
            `found no policy text in the page or its ${scripts.length} bundles; check the page by hand`,
          );
    },
  };
}

export type ResolveTxt = (name: string) => Promise<string[][]>;

/** B2 (c): DMARC for the sending domain (SendGrid sender admin@regroup-app.com). */
export function dmarcCheck(resolveTxt: ResolveTxt, domain: string): Check {
  return {
    name: `B2c DMARC TXT record on _dmarc.${domain}`,
    async run() {
      let records: string[][];
      try {
        records = await resolveTxt(`_dmarc.${domain}`);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? (err as Error).message;
        return fail(
          `no TXT record at _dmarc.${domain} (${code}). Add a DMARC record (v=DMARC1; p=none to start) at the ` +
            `DNS host so invitation and receipt mail is not junked (B2 c, Phase 5 in ${RUNBOOK})`,
        );
      }
      const dmarc = records.map((r) => r.join('')).find((r) => /^v=DMARC1/i.test(r));
      return dmarc
        ? pass(firstLine(dmarc).slice(0, 120))
        : fail(`TXT records at _dmarc.${domain} but none starts with v=DMARC1`);
    },
  };
}

export type HttpDeps = { exec: Exec; fetch: FetchLike; resolveTxt: ResolveTxt; spec: ProjectSpec };

export function httpGroup({ exec, fetch, resolveTxt, spec }: HttpDeps): Group {
  const origin = `https://${spec.domain}`;
  const prodOnly = (name: string, make: () => Check): Check =>
    spec.production ? make() : { name, run: async () => skip(`production only (not ${spec.id})`) };
  return {
    name: 'http',
    prepare: async () => ({
      checks: [
        routesCheck(fetch, origin),
        appLinksCheck(exec, origin, spec.id),
        assetlinksFingerprintCheck(fetch, origin),
        prodOnly('B3 privacy policy is not the legal-review draft', () =>
          privacyPolicyCheck(fetch, origin),
        ),
        prodOnly(`B2c DMARC TXT record on _dmarc.${spec.domain}`, () =>
          dmarcCheck(resolveTxt, spec.domain),
        ),
      ],
    }),
  };
}
