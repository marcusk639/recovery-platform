import { runChecks, skip, type Check, type NamedResult, type Report } from '../preflight/checks';

export const GROUP_NAMES = ['gcp', 'http', 'stripe', 'sentry'] as const;
export type GroupName = (typeof GROUP_NAMES)[number];

/** What a group needs before its checks can run: checks, or a one-line reason to skip it. */
export type Prepared = { checks: Check[]; secrets?: string[] } | { skip: string };

export type Group = { name: GroupName; prepare(): Promise<Prepared> };

/**
 * Runs the selected groups in order (later groups may read what earlier ones found, so the
 * order is the caller's). A group whose credential is missing becomes one SKIP line.
 */
export async function runGroups(
  groups: readonly Group[],
  only?: readonly string[],
): Promise<Report> {
  const results: NamedResult[] = [];
  for (const group of groups) {
    if (only && !only.includes(group.name)) continue;
    let prepared: Prepared;
    try {
      prepared = await group.prepare();
    } catch (err) {
      prepared = { skip: `could not start: ${(err as Error)?.message ?? String(err)}` };
    }
    if ('skip' in prepared) {
      const report = await runChecks([
        { name: `[${group.name}] all checks`, run: async () => skip(prepared.skip) },
      ]);
      results.push(...report.results);
      continue;
    }
    const named = prepared.checks.map((c) => ({ ...c, name: `[${group.name}] ${c.name}` }));
    results.push(...(await runChecks(named, prepared.secrets)).results);
  }
  return { ok: results.length > 0 && results.every((r) => r.ok), results };
}

export type Args = { project: string; only?: GroupName[]; json: boolean };

export function parseArgs(argv: readonly string[], projects: readonly string[]): Args {
  const args: Args = { project: 'phoenix-cleanhouse', json: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s, 2);
    const value = () => {
      const v = inline ?? argv[++i];
      if (!v) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === '--json') args.json = true;
    else if (flag === '--project') args.project = value();
    else if (flag === '--only') {
      const names = value()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const unknown = names.filter((n) => !(GROUP_NAMES as readonly string[]).includes(n));
      if (unknown.length || !names.length) {
        throw new Error(`--only takes ${GROUP_NAMES.join(',')} (got ${names.join(',') || '""'})`);
      }
      args.only = names as GroupName[];
    } else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!projects.includes(args.project)) {
    throw new Error(`--project must be one of ${projects.join(', ')}`);
  }
  return args;
}
