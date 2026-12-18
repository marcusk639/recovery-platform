/**
 * The ESLint ratchet (RN 0.88 upgrade, plan Task 11). src/ carries pre-existing
 * lint problems, so CI cannot run `eslint --max-warnings=0`; instead the gate
 * fails when any file gains a problem of a given rule beyond the committed
 * baseline. These tests drive run() with fake lint results, so no real ESLint
 * pass is needed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const {summarise, compare, run} = require('./eslint-ratchet');

const ROOT = '/pkg';

function result(file, messages) {
  return {filePath: path.join(ROOT, file), messages};
}
function msg(ruleId, line = 1, extra = {}) {
  return {ruleId, line, severity: 2, message: `${ruleId} problem`, ...extra};
}

/** Runs the gate against a temp baseline; returns exit code, output and baseline. */
async function gate({results, baseline, args = []}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-eslint-ratchet-'));
  const baselinePath = path.join(dir, 'eslint-baseline.json');
  if (baseline !== undefined) {
    fs.writeFileSync(baselinePath, JSON.stringify(baseline));
  }
  const lines = [];
  const log = (...parts) => lines.push(parts.join(' '));
  const code = await run({
    argv: args,
    root: ROOT,
    baselinePath,
    lint: async () => results,
    log,
    error: log,
  });
  const written = fs.existsSync(baselinePath)
    ? JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
    : undefined;
  return {code, output: lines.join('\n'), written};
}

const KNOWN = [result('src/a.ts', [msg('no-unused-vars')])];
const KNOWN_BASELINE = {total: 1, counts: {'src/a.ts :: no-unused-vars': 1}};

describe('summarise', () => {
  it('counts problems per file and rule, ignoring line numbers', () => {
    const {counts, fatal} = summarise(
      [
        result('src/a.ts', [
          msg('no-unused-vars', 3),
          msg('no-unused-vars', 90),
        ]),
        result('src/b.tsx', [
          msg('react-hooks/exhaustive-deps', 1, {severity: 1}),
        ]),
        result('src/clean.ts', []),
      ],
      ROOT,
    );
    expect(counts).toEqual({
      'src/a.ts :: no-unused-vars': 2,
      'src/b.tsx :: react-hooks/exhaustive-deps': 1,
    });
    expect(fatal).toEqual([]);
  });

  it('collects fatal parse errors separately instead of counting them', () => {
    const {counts, fatal} = summarise(
      [
        result('src/broken.ts', [
          msg(null, 4, {fatal: true, message: 'Unexpected token'}),
        ]),
      ],
      ROOT,
    );
    expect(counts).toEqual({});
    expect(fatal).toEqual(['src/broken.ts:4: Unexpected token']);
  });
});

describe('compare', () => {
  it('reports keys whose count rose or that are new, and keys that fell', () => {
    const {added, fixed} = compare(
      {'a :: r1': 2, 'b :: r2': 1, 'c :: r3': 1},
      {'a :: r1': 1, 'c :: r3': 3, 'd :: r4': 1},
    );
    expect(added).toEqual([
      {key: 'a :: r1', current: 2, baseline: 1},
      {key: 'b :: r2', current: 1, baseline: 0},
    ]);
    expect(fixed).toEqual([
      {key: 'c :: r3', current: 1, baseline: 3},
      {key: 'd :: r4', current: 0, baseline: 1},
    ]);
  });
});

describe('eslint ratchet gate', () => {
  it('passes when every problem is already in the baseline', async () => {
    const {code} = await gate({results: KNOWN, baseline: KNOWN_BASELINE});
    expect(code).toBe(0);
  });

  it('fails when a file gains a problem the baseline does not have', async () => {
    const {code, output} = await gate({
      results: [...KNOWN, result('src/new.ts', [msg('no-shadow')])],
      baseline: KNOWN_BASELINE,
    });
    expect(code).toBe(1);
    expect(output).toContain('src/new.ts :: no-shadow');
  });

  it('fails when one problem is fixed and another added elsewhere (same total)', async () => {
    const {code, output} = await gate({
      results: [result('src/b.ts', [msg('no-unused-vars')])],
      baseline: KNOWN_BASELINE,
    });
    expect(code).toBe(1);
    expect(output).toContain('src/b.ts :: no-unused-vars');
  });

  it('passes but asks for a regenerate when baseline problems are gone', async () => {
    const {code, output} = await gate({
      results: [result('src/a.ts', [])],
      baseline: KNOWN_BASELINE,
    });
    expect(code).toBe(0);
    expect(output).toContain('--update');
  });

  it('cannot check (exit 2) without a baseline', async () => {
    const {code} = await gate({results: KNOWN});
    expect(code).toBe(2);
  });

  it('cannot check (exit 2) when the baseline total disagrees with its counts', async () => {
    const {code, output} = await gate({
      results: KNOWN,
      baseline: {total: 5, counts: KNOWN_BASELINE.counts},
    });
    expect(code).toBe(2);
    expect(output).toContain('total');
  });

  it('cannot check (exit 2) when a file does not parse', async () => {
    const {code, output} = await gate({
      results: [
        ...KNOWN,
        result('src/broken.ts', [msg(null, 2, {fatal: true, message: 'Bad'})]),
      ],
      baseline: KNOWN_BASELINE,
    });
    expect(code).toBe(2);
    expect(output).toContain('src/broken.ts:2: Bad');
  });

  it('cannot check (exit 2) when ESLint linted no files', async () => {
    const {code} = await gate({results: [], baseline: KNOWN_BASELINE});
    expect(code).toBe(2);
  });

  it('writes the baseline with --update', async () => {
    const {code, written} = await gate({
      results: [
        ...KNOWN,
        result('src/b.ts', [msg('no-shadow'), msg('no-shadow', 9)]),
      ],
      baseline: KNOWN_BASELINE,
      args: ['--update'],
    });
    expect(code).toBe(0);
    expect(written).toEqual({
      total: 3,
      counts: {'src/a.ts :: no-unused-vars': 1, 'src/b.ts :: no-shadow': 2},
    });
  });

  it('regenerates over a hand-edited baseline whose total disagrees', async () => {
    const {code, written} = await gate({
      results: KNOWN,
      baseline: {total: 5, counts: KNOWN_BASELINE.counts},
      args: ['--update'],
    });
    expect(code).toBe(0);
    expect(written).toEqual(KNOWN_BASELINE);
  });

  it('refuses to replace a populated baseline with an empty one unless forced', async () => {
    const clean = [result('src/a.ts', [])];
    const refused = await gate({
      results: clean,
      baseline: KNOWN_BASELINE,
      args: ['--update'],
    });
    expect(refused.code).toBe(2);
    expect(refused.written).toEqual(KNOWN_BASELINE);

    const forced = await gate({
      results: clean,
      baseline: KNOWN_BASELINE,
      args: ['--update', '--force'],
    });
    expect(forced.code).toBe(0);
    expect(forced.written).toEqual({total: 0, counts: {}});
  });
});
