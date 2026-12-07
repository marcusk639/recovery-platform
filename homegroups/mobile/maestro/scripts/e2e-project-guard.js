#!/usr/bin/env node
/**
 * Refuses an e2e run unless the platform's Debug Firebase config is the
 * homegroups-e2e project and the Release config is still production.
 *
 *   node maestro/scripts/e2e-project-guard.js <ios|android> [--root <dir>]
 *
 * Exit 0 = safe to run; exit 1 = refused (every reason on stderr). Android
 * and iOS use different ids (com.recoveryconnect, org.recoveryconnect), so
 * only the Firebase project ids are compared, never the app ids.
 */
const fs = require('fs');
const path = require('path');

const PROD = 'recovery-connect-cad4b';
const E2E = 'homegroups-e2e';
const PHASE = 'Configure Firebase Environment (E2E)';
const ANDROID_DEBUG = 'android/app/src/debug/google-services.json';
const ANDROID_RELEASE = 'android/app/google-services.json';
const IOS_E2E = 'ios/GoogleService-Info-E2E.plist';
const IOS_RELEASE = 'ios/GoogleService-Info.plist';
const IOS_PBXPROJ = 'ios/RecoveryConnect.xcodeproj/project.pbxproj';

function read(root, rel, hint) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file))
    return {error: `missing ${rel}${hint ? ` — ${hint}` : ''}`};
  return {text: fs.readFileSync(file, 'utf8')};
}

function androidProjectId(text) {
  try {
    const id = JSON.parse(text).project_info?.project_id;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

function plistProjectId(text) {
  const m = /<key>PROJECT_ID<\/key>\s*<string>([^<]*)<\/string>/.exec(text);
  return m ? m[1] : null;
}

function expectProject(root, rel, expected, parse, hint) {
  const {text, error} = read(root, rel, hint);
  if (error) return [error];
  const id = parse(text);
  return id === expected
    ? []
    : [`${rel} has project_id ${JSON.stringify(id)}, expected ${expected}`];
}

function checkAndroid(root) {
  return [
    ...expectProject(
      root,
      ANDROID_DEBUG,
      E2E,
      androidProjectId,
      'add the homegroups-e2e Android app (Firebase console) and save its config here',
    ),
    ...expectProject(root, ANDROID_RELEASE, PROD, androidProjectId),
  ];
}

function checkIos(root) {
  const problems = [
    ...expectProject(root, IOS_E2E, E2E, plistProjectId),
    ...expectProject(root, IOS_RELEASE, PROD, plistProjectId),
  ];
  const pbx = read(root, IOS_PBXPROJ);
  if (pbx.error) problems.push(pbx.error);
  else if (!pbx.text.includes(`"${PHASE}"`)) {
    problems.push(
      `${IOS_PBXPROJ} no longer has the Debug "${PHASE}" build phase`,
    );
  }
  return problems;
}

function main(argv) {
  const platform = argv[0];
  const i = argv.indexOf('--root');
  const root = i >= 0 ? argv[i + 1] : path.join(__dirname, '..', '..');
  const checks = {android: checkAndroid, ios: checkIos};
  if (!checks[platform] || !root) {
    console.error('usage: e2e-project-guard.js <ios|android> [--root <dir>]');
    return 1;
  }
  const problems = checks[platform](root);
  if (problems.length) {
    console.error(
      `e2e guard REFUSED (${platform}):\n- ${problems.join('\n- ')}`,
    );
    return 1;
  }
  console.log(
    `e2e guard ok (${platform}): Debug -> ${E2E}, Release -> ${PROD}`,
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
