import { fail, pass, type Check } from '../preflight/checks';
import type { FetchLike } from './gcp/api';
import type { Group } from './groups';
import { RUNBOOK } from './projects';

export const SENTRY_TOKEN_ENV = 'SENTRY_READ_TOKEN';
const API = 'https://sentry.io/api/0';
/** The mobile app's project (its DSN's project id); the other two are created in C10 step 2. */
export const MOBILE_PROJECT_ID = '4306202';
export const SERVER_SLUGS = ['regroup-web', 'regroup-server'] as const;

type Project = { id: string; slug: string; organization?: { slug: string } };
type ProjectDetail = {
  dataScrubber?: boolean;
  dataScrubberDefaults?: boolean;
  scrubIPAddresses?: boolean;
};
type Found = { org: string; project: Project };

export type SentryApi = { get<T>(path: string): Promise<T> };

export function makeSentryApi(fetchImpl: FetchLike, token: string): SentryApi {
  return {
    async get<T>(path: string) {
      const res = await fetchImpl(`${API}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (res.status !== 200) throw new Error(`Sentry ${path} answered ${res.status}`);
      return JSON.parse(await res.text()) as T;
    },
  };
}

/** Every project the token can see, across its organizations. */
async function allProjects(api: SentryApi): Promise<Found[]> {
  const orgs = await api.get<{ slug: string }[]>('/organizations/');
  const out: Found[] = [];
  for (const { slug } of orgs) {
    const projects = await api.get<Project[]>(`/organizations/${slug}/projects/?per_page=100`);
    out.push(...projects.map((project) => ({ org: slug, project })));
  }
  return out;
}

export function scrubberProblems(d: ProjectDetail): string[] {
  return [
    d.dataScrubber !== true && 'Data Scrubber off',
    d.dataScrubberDefaults !== true && 'Use Default Scrubbers off',
    d.scrubIPAddresses !== true && 'Prevent Storing of IP Addresses off',
  ].filter((p): p is string => Boolean(p));
}

function scrubberCheck(
  name: string,
  find: () => Promise<Found | undefined>,
  api: SentryApi,
  missing: string,
): Check {
  return {
    name,
    async run() {
      const found = await find();
      if (!found) return fail(missing);
      const detail = await api.get<ProjectDetail>(`/projects/${found.org}/${found.project.slug}/`);
      const problems = scrubberProblems(detail);
      const where = `${found.org}/${found.project.slug}`;
      return problems.length
        ? fail(
            `${where}: ${problems.join(', ')}. Settings -> Security & Privacy (C10, Phase 4 in ${RUNBOOK})`,
          )
        : pass(`${where}: all three scrubber settings on`);
    },
  };
}

export function sentryGroup(
  env: Readonly<Record<string, string | undefined>>,
  fetchImpl: FetchLike,
): Group {
  return {
    name: 'sentry',
    async prepare() {
      const token = env[SENTRY_TOKEN_ENV];
      if (!token)
        return { skip: `${SENTRY_TOKEN_ENV} (a read-only Sentry token, project:read) is not set` };
      const api = makeSentryApi(fetchImpl, token);
      let projects: Promise<Found[]> | undefined;
      const list = () => (projects ??= allProjects(api));
      const checks: Check[] = [
        scrubberCheck(
          `C10 Sentry mobile project ${MOBILE_PROJECT_ID}: scrubbers on`,
          async () => (await list()).find((f) => f.project.id === MOBILE_PROJECT_ID),
          api,
          `the token sees no project with id ${MOBILE_PROJECT_ID}; use a token of the organization that holds it`,
        ),
        ...SERVER_SLUGS.map((slug) =>
          scrubberCheck(
            `C10 Sentry ${slug}: scrubbers on`,
            async () => (await list()).find((f) => f.project.slug === slug),
            api,
            `no Sentry project ${slug}: create it with the three scrubber settings (C10 step 2 in ${RUNBOOK})`,
          ),
        ),
      ];
      return { checks, secrets: [token] };
    },
  };
}
