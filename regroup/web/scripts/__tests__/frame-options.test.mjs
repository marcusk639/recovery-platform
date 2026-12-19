/**
 * Run: node --test scripts/__tests__/frame-options.test.mjs
 *
 * Clickjacking (D15). The CSP is Report-Only, and browsers ignore
 * frame-ancestors there, so X-Frame-Options: SAMEORIGIN is what stops another
 * site framing /login, /signup or /delete-account. The `ssr` function sends it
 * on every HTML response (the render and the fallback shell), and Hosting sends
 * it for static files. CI installs only regroup/web, not functions/, so this
 * transpiles functions/src/csp.ts with the web package's TypeScript and runs
 * the real setSecurityHeaders against a recording response.
 */
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '../..');
const FUNCTIONS_SRC = path.join(WEB, 'functions/src');

const loadCsp = () => {
  const source = fs.readFileSync(path.join(FUNCTIONS_SRC, 'csp.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018 },
  });
  const module = { exports: {} };
  new Function('exports', 'module', 'require', 'process', outputText)(
    module.exports,
    module,
    require,
    { env: {} },
  );
  return module.exports;
};

test('setSecurityHeaders sends X-Frame-Options SAMEORIGIN with the CSP', () => {
  const csp = loadCsp();
  const sent = {};
  csp.setSecurityHeaders({ setHeader: (name, value) => (sent[name] = value) });
  assert.strictEqual(sent['X-Frame-Options'], 'SAMEORIGIN');
  assert.strictEqual(sent['Content-Security-Policy-Report-Only'], csp.CONTENT_SECURITY_POLICY);
});

test('ssr sets the security headers on the render and on the fallback shell', () => {
  const index = fs.readFileSync(path.join(FUNCTIONS_SRC, 'index.ts'), 'utf8');
  const sendShell = index.slice(index.indexOf('function sendShell'), index.indexOf('const SSR_MIN_INSTANCES'));
  assert.match(sendShell, /setSecurityHeaders\(res\);\s*res\.status\(200\)/);
  const handler = index.slice(index.indexOf('export const ssr'));
  assert.match(handler, /setSecurityHeaders\(response\);[\s\S]*getApp\(\)\(req, res\)/);
  // No response path sets the CSP alone, without the frame header.
  assert.doesNotMatch(index, /setHeader\(\s*CSP_HEADER_NAME/);
});

test('Hosting sends X-Frame-Options SAMEORIGIN for every path', () => {
  const config = JSON.parse(fs.readFileSync(path.join(WEB, 'firebase.json'), 'utf8'));
  const all = config.hosting.headers.find((entry) => entry.source === '**');
  assert.ok(all, 'a headers entry for "**"');
  assert.deepStrictEqual(
    all.headers.filter((h) => h.key === 'X-Frame-Options'),
    [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
  );
});
