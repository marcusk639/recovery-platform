/**
 * The Android manifest across the RN 0.88 upgrade (plan Task 3).
 *
 * targetSdk 36 means Android 13+ shows the notification permission prompt only
 * when POST_NOTIFICATIONS is declared; NotificationService requests it at
 * runtime, and without the declaration that request silently does nothing.
 * The deep-link intent filters must survive the template merge unchanged.
 */
const fs = require('fs');
const path = require('path');

const manifest = fs.readFileSync(
  path.resolve(__dirname, '..', 'android/app/src/main/AndroidManifest.xml'),
  'utf8',
);

const intentFilters = [
  ...manifest.matchAll(/<intent-filter[\s\S]*?<\/intent-filter>/g),
].map(m => m[0]);
const dataTags = filter =>
  [...filter.matchAll(/<data\b[^>]*\/>/g)].map(m => m[0]);
const attr = (tag, name) =>
  (tag.match(new RegExp(`android:${name}="([^"]*)"`)) || [])[1];

describe('AndroidManifest', () => {
  it('declares POST_NOTIFICATIONS so Android 13+ can prompt for push', () => {
    expect(manifest).toMatch(
      /<uses-permission\s+android:name="android\.permission\.POST_NOTIFICATIONS"\s*\/>/,
    );
  });

  it('keeps the verified https invite and group links', () => {
    const verified = intentFilters
      .filter(f => /android:autoVerify="true"/.test(f))
      .flatMap(dataTags)
      .map(
        t =>
          `${attr(t, 'scheme')}://${attr(t, 'host')}${attr(t, 'pathPrefix')}`,
      )
      .sort();
    expect(verified).toEqual([
      'https://homegroups-app.com/join',
      'https://recovery-connect-cad4b.web.app/groups',
      'https://recovery-connect-cad4b.web.app/join',
    ]);
  });

  it('keeps the homegroups-app custom scheme', () => {
    const schemes = intentFilters
      .filter(f => !/android:autoVerify="true"/.test(f))
      .flatMap(dataTags)
      .map(t => attr(t, 'scheme'));
    expect(schemes).toEqual(['homegroups-app']);
  });
});
