/**
 * Run: node --test scripts/__tests__/contact-email.test.mjs
 *
 * Regroup's support address is admin@regroup-app.com (privacy policy, terms,
 * account deletion copy). The /contact page once built it from the app name,
 * `admin@{{appName.toLowerCase()}}.com`, which renders admin@regroup.com, a
 * domain Regroup doesn't own: mail sent there, with whatever personal details
 * a visitor writes, goes to someone else. Karma can't render the marketing
 * pages (an <img> crashes the karma server), so this reads the templates.
 */
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '../../src/app');

const templates = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return templates(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });

test('the /contact page shows the support address', () => {
  const html = fs.readFileSync(
    path.join(APP, 'components/inner-pages/contact-page/contact-page.component.html'),
    'utf8',
  );
  assert.match(html, /admin@regroup-app\.com/);
});

test('no template builds an email address from an interpolation', () => {
  const offenders = templates(APP).filter((file) =>
    /@\{\{[^}]*\}\}/.test(fs.readFileSync(file, 'utf8')),
  );
  assert.deepStrictEqual(
    offenders.map((file) => path.relative(APP, file)),
    [],
  );
});
