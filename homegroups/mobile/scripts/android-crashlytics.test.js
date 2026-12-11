/**
 * The Crashlytics Gradle plugin on Android.
 *
 * From RNFirebase 26 the Crashlytics SDK throws at process start ("The
 * Crashlytics build ID is missing") unless the Crashlytics Gradle plugin wrote
 * a build ID into the app, so without it every Android build crashes before
 * any JS runs. The plugin has to be applied after google-services.
 */
const fs = require('fs');
const path = require('path');

const read = rel =>
  fs.readFileSync(path.resolve(__dirname, '..', 'android', rel), 'utf8');

describe('Crashlytics Gradle plugin', () => {
  it('is on the root buildscript classpath', () => {
    expect(read('build.gradle')).toMatch(
      /classpath\(\s*["']com\.google\.firebase:firebase-crashlytics-gradle:[\d.]+["']\s*\)/,
    );
  });

  it('is applied to the app after google-services', () => {
    const plugins = [
      ...read('app/build.gradle').matchAll(/^apply plugin:\s*["']([^"']+)["']/gm),
    ].map(m => m[1]);
    const services = plugins.indexOf('com.google.gms.google-services');
    const crashlytics = plugins.indexOf('com.google.firebase.crashlytics');
    expect(services).toBeGreaterThanOrEqual(0);
    expect(crashlytics).toBeGreaterThan(services);
  });
});
