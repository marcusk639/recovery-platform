import type { FetchLike, FetchResponse, Gcp } from '../../launchcheck/gcp/api';
import { ApiError } from '../../launchcheck/gcp/api';
import { PROJECTS } from '../../launchcheck/projects';

export const PROD = PROJECTS['phoenix-cleanhouse'];
export const STAGING = PROJECTS['regroup-e2e'];

type Route = unknown | ApiError | ((body: unknown) => unknown);

/**
 * A Gcp answering from a table keyed by URL substring (the longest matching key wins).
 * An ApiError value is thrown; a function value is called with the POST body.
 */
export function fakeGcp(
  routes: Record<string, Route>,
  project = 'phoenix-cleanhouse',
): Gcp & { calls: string[] } {
  const calls: string[] = [];
  const answer = (url: string, body?: unknown) => {
    calls.push(url);
    const key = Object.keys(routes)
      .filter((k) => url.includes(k))
      .sort((a, b) => b.length - a.length)[0];
    if (key === undefined) throw new ApiError(404, `HTTP 404 NOT_FOUND: no route for ${url}`);
    const value = routes[key];
    if (value instanceof ApiError) throw value;
    return typeof value === 'function' ? (value as (b: unknown) => unknown)(body) : value;
  };
  return {
    project,
    calls,
    get: async <T>(url: string) => answer(url) as T,
    post: async <T>(url: string, body: unknown) => answer(url, body) as T,
    list: async <T>(url: string, key: string) =>
      (((answer(url) as Record<string, unknown>)[key] as T[] | undefined) ?? []) as T[],
  };
}

export const response = (
  status: number,
  body: string,
  headers: Record<string, string> = {},
): FetchResponse => ({
  status,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  text: async () => body,
});

/** A fetch answering by exact URL; anything else is a 404. Records each request. */
export function fakeFetch(
  table: Record<string, FetchResponse | (() => FetchResponse)>,
): FetchLike & { requests: { url: string; headers?: Record<string, string> }[] } {
  const requests: { url: string; headers?: Record<string, string> }[] = [];
  const f = (async (url, init) => {
    requests.push({ url, headers: init?.headers });
    const r = table[url];
    if (!r) return response(404, 'not found');
    return typeof r === 'function' ? r() : r;
  }) as FetchLike & { requests: typeof requests };
  f.requests = requests;
  return f;
}
