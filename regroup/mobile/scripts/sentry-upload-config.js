/**
 * Whether a store build can upload its JS source maps and native debug symbols
 * to Sentry (launch-readiness S11 / ledger AO-U8). Without them, production
 * crash reports arrive minified and unsymbolicated.
 *
 * Where each platform reads its configuration:
 *   iOS      the "Bundle React Native code and images" and "Upload Debug Symbols
 *            to Sentry" phases (ios/rats.xcodeproj/project.pbxproj) run sentry-cli
 *            only when ios/sentry.properties exists or SENTRY_ORG, SENTRY_PROJECT
 *            and SENTRY_AUTH_TOKEN are all set; otherwise they skip silently.
 *   Android  @sentry/react-native's sentry.gradle(.kts) runs sentry-cli for every
 *            release bundle, with android/sentry.properties when present and the
 *            same variables otherwise.
 *
 * Either source works: the gitignored sentry.properties files (defaults.org,
 * defaults.project, auth.token) or the three variables exported in the build
 * shell. A SENTRY_AUTH_TOKEN alone is not enough (some tools export one
 * globally). SENTRY_DISABLE_AUTO_UPLOAD=true is the explicit opt-out.
 *
 * Used by check-release-env.js --release. Never returns a value, only names.
 */
const fs = require('fs');
const path = require('path');

const MOBILE_ROOT = path.join(__dirname, '..');
const ENV_KEYS = ['SENTRY_ORG', 'SENTRY_PROJECT', 'SENTRY_AUTH_TOKEN'];

/** Parses a Java-style .properties file into a plain object. */
function parseProperties(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const match = line.match(/^([^=:\s]+)\s*[=:]\s*(.*)$/);
    if (match) out[match[1]] = match[2].trim();
  }
  return out;
}

function readFileOrNull(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (_) {
    return null;
  }
}

/**
 * @param {object} [options]
 * @param {Record<string, string|undefined>} [options.env]
 * @param {(file: string) => string|null} [options.readFile]
 * @param {string} [options.root] regroup/mobile
 * @returns {{ problems: string[], notes: string[] }}
 */
function sentryUploadProblems({
  env = process.env,
  readFile = readFileOrNull,
  root = MOBILE_ROOT,
} = {}) {
  if (env.SENTRY_DISABLE_AUTO_UPLOAD === 'true') {
    return {
      problems: [],
      notes: [
        'SENTRY_DISABLE_AUTO_UPLOAD=true: this build uploads no source maps or debug symbols, ' +
          'so its crash reports in Sentry will be unsymbolicated',
      ],
    };
  }
  if (ENV_KEYS.every((key) => Boolean(env[key]))) {
    return { problems: [], notes: [] };
  }
  const problems = [];
  for (const platform of ['ios', 'android']) {
    const file = path.join(root, platform, 'sentry.properties');
    const text = readFile(file);
    const where = `${platform}/sentry.properties`;
    if (text === null) {
      problems.push(
        `Sentry upload is not configured for ${platform}: no ${where}, and ` +
          `${ENV_KEYS.join(', ')} are not all set`,
      );
      continue;
    }
    const props = parseProperties(text);
    const missing = [];
    if (!props['defaults.org'] && !env.SENTRY_ORG) missing.push('defaults.org');
    if (!props['defaults.project'] && !env.SENTRY_PROJECT) missing.push('defaults.project');
    if (!props['auth.token'] && !env.SENTRY_AUTH_TOKEN) {
      missing.push('auth.token (or SENTRY_AUTH_TOKEN)');
    }
    if (missing.length > 0) {
      problems.push(`${where} is missing ${missing.join(', ')}`);
    }
  }
  return { problems, notes: [] };
}

module.exports = { sentryUploadProblems, parseProperties };
