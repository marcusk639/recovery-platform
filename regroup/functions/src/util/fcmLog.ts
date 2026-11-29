/**
 * What a log line may say about a failed FCM send. A device token is a
 * credential for pushing to that phone, so it is never logged: only the
 * error code and a short marker (the first 8 hex digits of its SHA-256),
 * which tells repeated failures of one device apart without revealing it.
 */
import { createHash } from 'crypto';

export const deviceMarker = (token: unknown): string =>
  typeof token === 'string' && token !== ''
    ? createHash('sha256').update(token).digest('hex').slice(0, 8)
    : 'none';

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : 'unknown';
};

/** The log fields for one failed send to `token`. */
export const sendFailure = (token: unknown, error: unknown): { code: string; device: string } => ({
  code: codeOf(error),
  device: deviceMarker(token),
});
