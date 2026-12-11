/**
 * Android network security config, Debug vs Release.
 *
 * The main manifest sets android:networkSecurityConfig, and once that is set
 * Android ignores android:usesCleartextTraffic, so the debug manifest's
 * cleartext flag never applied: Debug builds could not reach Metro
 * ("CLEARTEXT communication to 10.0.2.2 not permitted"). A debug-only resource
 * of the same name overrides it for Metro's hosts only; Release keeps the
 * strict config with cleartext off.
 */
const fs = require('fs');
const path = require('path');

const read = rel =>
  fs.readFileSync(
    path.resolve(__dirname, '..', 'android/app/src', rel),
    'utf8',
  );
const RES = 'res/xml/network_security_config.xml';

const cleartextDomains = xml =>
  [
    ...xml.matchAll(
      /<domain-config\s+cleartextTrafficPermitted="true"\s*>([\s\S]*?)<\/domain-config>/g,
    ),
  ].flatMap(m =>
    [...m[1].matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map(d => d[1].trim()),
  );

describe('network security config', () => {
  it('lets Debug builds reach Metro over cleartext on localhost and the emulator host', () => {
    expect(cleartextDomains(read(`debug/${RES}`)).sort()).toEqual(
      ['10.0.2.2', '10.0.3.2', 'localhost'].sort(),
    );
  });

  it('keeps cleartext off everywhere else in Debug', () => {
    expect(read(`debug/${RES}`)).toMatch(
      /<base-config\s+cleartextTrafficPermitted="false"/,
    );
  });

  it('keeps Release strict: no cleartext domain at all', () => {
    const main = read(`main/${RES}`);
    expect(cleartextDomains(main)).toEqual([]);
    expect(main).toMatch(/<base-config\s+cleartextTrafficPermitted="false"/);
  });
});
