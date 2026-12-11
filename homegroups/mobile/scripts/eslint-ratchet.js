#!/usr/bin/env node
/**
 * ESLint ratchet for homegroups/mobile (RN 0.88 upgrade, plan Task 11).
 *
 * src/ carries hundreds of pre-existing lint problems (mostly unused variables,
 * exhaustive-deps and inline styles), so a clean-run gate such as
 * `eslint src --max-warnings=0` would fail on day one, and fixing them all is out
 * of the upgrade's scope. Instead the known problems are pinned in
 * scripts/eslint-baseline.json and this script fails only when a problem appears
 * that the baseline does not have. Errors and warnings both count.
 *
 * The baseline is a count per `<file> :: <rule>`, not one total: with a bare
 * total, fixing one problem would let a new one through anywhere else. Line
 * numbers are left out so unrelated edits that shift a known problem do not look
 * like a new one. Moving code that carries a pinned problem to another file does
 * look new; regenerate the baseline in the same change and say why.
 *
 * When problems are fixed the script says so and asks for a regenerate, so the
 * baseline only shrinks:
 *   node scripts/eslint-ratchet.js --update
 *
 * Exit codes: 0 no new problems, 1 new problems, 2 the check could not be made.
 */
const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.resolve(__dirname, '..');
const BASELINE_PATH = path.join(__dirname, 'eslint-baseline.json');
const TARGETS = ['src'];
const SEP = ' :: ';

class CannotCheck extends Error {}

function sortKeys(obj) {
  return Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** ESLint results -> `{counts: {'<file> :: <rule>': n}, fatal: ['<file>:<line>: <msg>']}`. */
function summarise(results, root) {
  const counts = {};
  const fatal = [];
  for (const file of results) {
    const rel = path.relative(root, file.filePath).split(path.sep).join('/');
    for (const m of file.messages) {
      if (m.fatal) {
        fatal.push(`${rel}:${m.line}: ${m.message}`);
        continue;
      }
      const key = `${rel}${SEP}${m.ruleId || '<no-rule>'}`;
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return {counts: sortKeys(counts), fatal};
}

function total(counts) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** Keys whose count rose (or are new) and keys whose count fell (or are gone). */
function compare(current, baseline) {
  const keys = [
    ...new Set([...Object.keys(current), ...Object.keys(baseline)]),
  ].sort();
  const added = [];
  const fixed = [];
  for (const key of keys) {
    const now = current[key] || 0;
    const then = baseline[key] || 0;
    if (now > then) {
      added.push({key, current: now, baseline: then});
    } else if (now < then) {
      fixed.push({key, current: now, baseline: then});
    }
  }
  return {added, fixed};
}

function readBaseline(baselinePath) {
  if (!fs.existsSync(baselinePath)) {
    throw new CannotCheck(
      `No baseline at ${baselinePath}. Create it with: node scripts/eslint-ratchet.js --update`,
    );
  }
  const data = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const counts = data.counts || {};
  // A hand-edited baseline whose total no longer matches its entries is not
  // trusted: regenerate it rather than guess which side was meant.
  const sum = total(counts);
  if (data.total !== sum) {
    throw new CannotCheck(
      `Baseline total ${data.total} does not match the sum of its counts (${sum}). ` +
        'Regenerate it with --update instead of editing it by hand.',
    );
  }
  return counts;
}

async function lintWithEslint(root) {
  const {ESLint} = require('eslint');
  const eslint = new ESLint({cwd: root});
  return eslint.lintFiles(TARGETS);
}

async function check({argv, root, baselinePath, lint, log, error}) {
  const results = await lint(root);
  // An empty result set means nothing was linted (wrong cwd, moved src/); it
  // would otherwise compare as "every baseline problem is fixed" and pass.
  if (results.length === 0) {
    throw new CannotCheck('ESLint linted no files, so nothing was checked.');
  }
  const {counts, fatal} = summarise(results, root);
  if (fatal.length > 0) {
    throw new CannotCheck(
      `ESLint could not parse ${fatal.length} file(s):\n${fatal.join('\n')}`,
    );
  }

  if (argv.includes('--update')) {
    // Only the old counts matter here, so a baseline whose total was edited by
    // hand can still be regenerated (readBaseline would refuse it).
    const existing = fs.existsSync(baselinePath)
      ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')).counts || {}
      : {};
    const pinned = total(existing);
    if (total(counts) === 0 && pinned > 0 && !argv.includes('--force')) {
      error(
        `Refusing to replace a ${pinned}-problem baseline with an empty one. ` +
          'If src/ really is lint-clean, re-run with --force.',
      );
      return 2;
    }
    const data = {total: total(counts), counts};
    const pairs = Object.keys(counts).length;
    fs.writeFileSync(baselinePath, `${JSON.stringify(data, null, 2)}\n`);
    log(
      `Wrote ${data.total} problem(s), ${pairs} file/rule pair(s), to ${baselinePath}`,
    );
    return 0;
  }

  const baseline = readBaseline(baselinePath);
  const {added, fixed} = compare(counts, baseline);
  const now = total(counts);
  const then = total(baseline);
  log(`eslint problems in ${TARGETS.join(', ')}: ${now} (baseline ${then})`);

  if (added.length > 0) {
    error(
      `\nFAIL: ${added.length} file/rule pair(s) have more problems than the baseline. ` +
        'Fix them (npx eslint <file>), or justify a regenerate:\n',
    );
    error(
      added
        .map(a => `  ${a.key}: ${a.current} (baseline ${a.baseline})`)
        .join('\n'),
    );
    return 1;
  }
  if (fixed.length > 0) {
    log(
      `\n${fixed.length} file/rule pair(s) have fewer problems than the baseline. Regenerate it:\n` +
        '  cd homegroups/mobile && node scripts/eslint-ratchet.js --update\n' +
        'Leaving the old counts lets those problems come back unnoticed.',
    );
  }
  return 0;
}

/** Testable entry point: resolves to the exit code. */
async function run({
  argv = process.argv.slice(2),
  root = PKG_ROOT,
  baselinePath = BASELINE_PATH,
  lint = lintWithEslint,
  log = console.log,
  error = console.error,
} = {}) {
  try {
    return await check({argv, root, baselinePath, lint, log, error});
  } catch (err) {
    error(`\nFAIL: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

module.exports = {summarise, compare, run};

if (require.main === module) {
  run().then(code => process.exit(code));
}
