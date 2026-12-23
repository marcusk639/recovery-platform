/**
 * scripts/e2e/jdk.sh: ensure_jdk21 runs under `set -euo pipefail`. A missing
 * java, or the macOS /usr/bin/java stub (exits 1), must reach the Homebrew
 * openjdk@21 fallback or the "needs JDK 21+" message, not abort silently.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const JDK_SH = path.resolve(__dirname, '../../../scripts/e2e/jdk.sh');

function fakeBin(dir: string, name: string, script: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

/**
 * Runs ensure_jdk21 in a strict shell whose PATH holds only `bin` and links to
 * sed and head. No system directory goes on PATH: on Linux /bin is /usr/bin,
 * where the CI runner's real java lives.
 */
function run(bin: string, prefixes: string) {
  const tools = path.join(path.dirname(bin), `tools-${path.basename(bin)}`);
  fs.mkdirSync(tools, { recursive: true });
  for (const tool of ['sed', 'head']) {
    const link = path.join(tools, tool);
    if (!fs.existsSync(link)) fs.symlinkSync(`/usr/bin/${tool}`, link);
  }
  return spawnSync(
    '/bin/bash',
    [
      '-c',
      `set -euo pipefail; source "${JDK_SH}"; ensure_jdk21; echo "JAVA_HOME=\${JAVA_HOME:-unset}"`,
    ],
    {
      encoding: 'utf8',
      env: { PATH: `${bin}:${tools}`, HG_E2E_JDK_PREFIXES: prefixes, HOME: os.tmpdir() },
    },
  );
}

describe('ensure_jdk21', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jdk21-'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('accepts a java that is already 21+', () => {
    fakeBin(path.join(tmp, 'bin'), 'java', 'echo \'openjdk version "21.0.4" 2024-07-16\' >&2');
    const res = run(path.join(tmp, 'bin'), path.join(tmp, 'none'));
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('JAVA_HOME=unset');
  });

  it('falls back to Homebrew openjdk@21 when java is the failing macOS stub', () => {
    fakeBin(path.join(tmp, 'bin'), 'java', "echo 'Unable to locate a Java Runtime.' >&2; exit 1");
    const home = path.join(tmp, 'brew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home');
    fakeBin(path.join(home, 'bin'), 'java', 'exit 0');
    const res = run(path.join(tmp, 'bin'), path.join(tmp, 'brew'));
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(`JAVA_HOME=${home}`);
  });

  it('explains the missing JDK and fails when there is no java and no fallback', () => {
    const res = run(path.join(tmp, 'empty-bin'), path.join(tmp, 'none'));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('needs JDK 21+');
  });

  it('does not take an old java as good enough', () => {
    fakeBin(path.join(tmp, 'bin'), 'java', 'echo \'openjdk version "17.0.2" 2022-01-18\' >&2');
    const res = run(path.join(tmp, 'bin'), path.join(tmp, 'none'));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('needs JDK 21+');
  });
});
