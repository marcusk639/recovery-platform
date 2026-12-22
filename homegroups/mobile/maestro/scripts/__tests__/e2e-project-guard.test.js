const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const GUARD = path.join(__dirname, '..', 'e2e-project-guard.js');
const PROD = 'recovery-connect-cad4b';
const E2E = 'homegroups-e2e';
const PHASE = 'Configure Firebase Environment (E2E)';

const androidJson = (id) => JSON.stringify({ project_info: { project_id: id } });
const plist = (id) =>
  `<plist><dict><key>PROJECT_ID</key>\n<string>${id}</string></dict></plist>`;

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// A healthy tree; each case overrides or removes one file.
function fixture(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-guard-'));
  const files = {
    'android/app/google-services.json': androidJson(PROD),
    'android/app/src/debug/google-services.json': androidJson(E2E),
    'ios/GoogleService-Info.plist': plist(PROD),
    'ios/GoogleService-Info-E2E.plist': plist(E2E),
    'ios/RecoveryConnect.xcodeproj/project.pbxproj': `name = "${PHASE}";`,
    ...overrides,
  };
  for (const [rel, text] of Object.entries(files)) {
    if (text !== null) write(root, rel, text);
  }
  return root;
}

function run(platform, root) {
  return spawnSync('node', [GUARD, platform, '--root', root], { encoding: 'utf8' });
}

describe('e2e-project-guard', () => {
  describe('android', () => {
    it('passes for a debug config on homegroups-e2e and a production release config', () => {
      expect(run('android', fixture()).status).toBe(0);
    });

    it('refuses a debug config pointing at production', () => {
      const r = run(
        'android',
        fixture({ 'android/app/src/debug/google-services.json': androidJson(PROD) }),
      );
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(PROD);
    });

    it('refuses a missing debug config with an actionable message', () => {
      const r = run('android', fixture({ 'android/app/src/debug/google-services.json': null }));
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('missing android/app/src/debug/google-services.json');
      expect(r.stderr).toContain('add the homegroups-e2e Android app');
    });

    it('refuses a release config that is not production', () => {
      const r = run('android', fixture({ 'android/app/google-services.json': androidJson(E2E) }));
      expect(r.status).not.toBe(0);
    });

    it('refuses an unparseable debug config', () => {
      const r = run('android', fixture({ 'android/app/src/debug/google-services.json': '{' }));
      expect(r.status).not.toBe(0);
    });
  });

  describe('ios', () => {
    it('passes with the E2E plist on homegroups-e2e and the Debug phase present', () => {
      expect(run('ios', fixture()).status).toBe(0);
    });

    it('refuses an E2E plist pointing at production', () => {
      const r = run('ios', fixture({ 'ios/GoogleService-Info-E2E.plist': plist(PROD) }));
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(PROD);
    });

    it('refuses a missing E2E plist', () => {
      expect(run('ios', fixture({ 'ios/GoogleService-Info-E2E.plist': null })).status).not.toBe(0);
    });

    it('refuses a project without the Configure Firebase Environment (E2E) phase', () => {
      const r = run(
        'ios',
        fixture({ 'ios/RecoveryConnect.xcodeproj/project.pbxproj': 'name = "Other";' }),
      );
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(PHASE);
    });

    it('refuses a release plist that is not production', () => {
      expect(run('ios', fixture({ 'ios/GoogleService-Info.plist': plist(E2E) })).status).not.toBe(
        0,
      );
    });
  });

  it('refuses an unknown platform', () => {
    expect(run('web', fixture()).status).not.toBe(0);
  });
});
