import { firstLine, type Exec } from '../../preflight/checks';

/** The subset of WHATWG fetch the checks use; tests pass a fake. */
export type FetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  redirect?: 'manual' | 'follow';
};
export type FetchResponse = {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
};
export type FetchLike = (url: string, init?: FetchInit) => Promise<FetchResponse>;

/** An API error whose message is the service's own (no credential in it). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Gcp = {
  project: string;
  get<T>(url: string): Promise<T>;
  /** POST for read-only RPCs only (runQuery, entries:list, getIamPolicy). */
  post<T>(url: string, body: unknown): Promise<T>;
  /** Follows nextPageToken; `key` is the array field of each page. */
  list<T>(url: string, key: string): Promise<T[]>;
};

function errorMessage(status: number, text: string): string {
  try {
    const e = (JSON.parse(text) as { error?: { status?: string; message?: string } }).error;
    if (e?.message) return `HTTP ${status} ${e.status ?? ''}: ${e.message}`.slice(0, 400);
  } catch {
    // not JSON
  }
  return `HTTP ${status}: ${firstLine(text).slice(0, 200)}`;
}

export function makeGcp(fetchImpl: FetchLike, token: string, project: string): Gcp {
  const headers = {
    authorization: `Bearer ${token}`,
    // User credentials need a quota project for some APIs (Identity Toolkit, Logging).
    'x-goog-user-project': project,
    'content-type': 'application/json',
  };
  async function call<T>(url: string, init: FetchInit): Promise<T> {
    const res = await fetchImpl(url, { ...init, headers });
    const text = await res.text();
    if (res.status < 200 || res.status >= 300)
      throw new ApiError(res.status, errorMessage(res.status, text));
    return (text ? JSON.parse(text) : {}) as T;
  }
  const gcp: Gcp = {
    project,
    get: (url) => call(url, { method: 'GET' }),
    post: (url, body) => call(url, { method: 'POST', body: JSON.stringify(body) }),
    async list<T>(url: string, key: string) {
      const out: T[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 50; page++) {
        const sep = url.includes('?') ? '&' : '?';
        const pageUrl = pageToken ? `${url}${sep}pageToken=${encodeURIComponent(pageToken)}` : url;
        const res = await gcp.get<Record<string, unknown>>(pageUrl);
        out.push(...((res[key] as T[] | undefined) ?? []));
        pageToken = res.nextPageToken as string | undefined;
        if (!pageToken) return out;
      }
      throw new Error(`${url}: more than 50 pages; refusing to guess`);
    },
  };
  return gcp;
}

/**
 * The signed-in gcloud account's access token, else Application Default Credentials'.
 * Returns a reason instead when neither is available.
 */
export async function gcloudToken(exec: Exec): Promise<{ token: string } | { reason: string }> {
  const user = await exec('gcloud', ['auth', 'print-access-token']);
  if (user.code === 127) return { reason: 'gcloud is not installed' };
  const token = firstLine(user.stdout);
  if (user.code === 0 && token) return { token };
  const adc = await exec('gcloud', ['auth', 'application-default', 'print-access-token']);
  const adcToken = firstLine(adc.stdout);
  if (adc.code === 0 && adcToken) return { token: adcToken };
  return { reason: 'gcloud is not signed in (gcloud auth login, as an owner of the project)' };
}

export const FIRESTORE = (p: string) =>
  `https://firestore.googleapis.com/v1/projects/${p}/databases/(default)`;
