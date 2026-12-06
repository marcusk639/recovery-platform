import type { FetchFn } from '../stagingOperator/stagingClient';
import type { StagingConfig } from '../stagingOperator/staging';
import type { ClientPort } from './ports';

const parse = (text: string): unknown => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const errorMessage = (body: unknown): string | undefined => {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === 'string' ? message : undefined;
};

/**
 * A signed-in client over the public REST endpoints, as the app reaches them:
 * Identity Toolkit for the ID token, Firebase Storage's upload endpoint (which
 * evaluates the deployed Storage rules) and the callables' HTTPS protocol.
 * Errors name the endpoint and status, never a token.
 */
export function createClientPort(
  config: StagingConfig,
  bucket: string,
  fetchFn: FetchFn,
): ClientPort {
  const functionsBase = `https://us-central1-${config.projectId}.cloudfunctions.net`;
  return {
    async signInWithCustomToken(customToken) {
      const res = await fetchFn(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${config.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: customToken, returnSecureToken: true }),
        },
      );
      const body = parse(await res.text()) as { idToken?: unknown } | null;
      if (!res.ok || typeof body?.idToken !== 'string') {
        throw new Error(
          `signInWithCustomToken failed (HTTP ${res.status}): ${errorMessage(body) ?? 'no idToken'}`,
        );
      }
      return body.idToken;
    },

    async upload(idToken, path, contentType, body) {
      const url =
        `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o` +
        `?uploadType=media&name=${encodeURIComponent(path)}`;
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { Authorization: `Firebase ${idToken}`, 'Content-Type': contentType },
        body: new Uint8Array(body),
      });
      const parsed = parse(await res.text());
      return { status: res.status, message: res.ok ? undefined : errorMessage(parsed) };
    },

    async callFunction(idToken, name, data) {
      const res = await fetchFn(`${functionsBase}/${name}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data }),
      });
      return { httpStatus: res.status, body: parse(await res.text()) };
    },
  };
}
