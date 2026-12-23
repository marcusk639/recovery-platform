import { logger } from "firebase-functions";
import { Location } from "../entities/GeocodeResponse";
import { DirectoryMeeting } from "../entities/DirectoryMeeting";
import { logFailure } from "../utils/logFailure";

/**
 * Client for recovery-api's shared meeting directory (`findMeetings` callable).
 *
 * recovery-api is the single owner of the cross-product meeting directory.
 * Homegroups calls it SERVER-TO-SERVER with service-key auth — never a direct
 * end-user call, since a `recovery-connect-cad4b` Firebase ID token cannot be
 * verified by the `recovery-platform` project. Homegroups authenticates the end
 * user against its own Firebase Auth first, then forwards the (uid, email) for
 * recovery-api's privacy-safe attribution audit.
 *
 * The endpoint is a Firebase v2 callable, so we POST the callable wire protocol
 * (`{ data }` request body, `{ result }` response body) with the service-auth
 * headers recovery-api's `requireServiceAuth` reads off the raw request.
 */

/** Canonical app-id for homegroups in recovery-api's app registry. */
const HOMEGROUPS_APP_ID = "homegroups";

export interface DirectorySearchInput {
  location: Location;
  /** Lowercase day name, e.g. "monday". Omit to search all days. */
  day?: string;
  /** Free-form type filter applied by recovery-api. */
  type?: string;
  radiusMeters?: number;
}

export interface DirectoryCaller {
  uid: string;
  email?: string;
}

export interface DirectoryClientDeps {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  apiKey?: string;
}

/** Shorter than this function's 60 s limit, so its own meetings can still be returned. */
const DIRECTORY_TIMEOUT_MS = 45_000;

/**
 * recovery-api's deployed callables (not a secret). RECOVERY_API_BASE_URL only
 * reaches a deploy through an uncommitted functions/.env, and a deploy without
 * that file turned the directory off in production on 2026-12-23.
 */
const DEPLOYED_RECOVERY_API_BASE_URL =
  "https://us-central1-recovery-platform-e6cb3.cloudfunctions.net";

/**
 * The env var when set; otherwise the deployed recovery-api, except in the
 * emulator, which sets the URL to the local recovery-api and must fail closed
 * rather than send its traffic to production.
 * @return {string | undefined} the base URL, or undefined in the emulator.
 */
function resolveBaseUrl(): string | undefined {
  if (process.env.RECOVERY_API_BASE_URL) {
    return process.env.RECOVERY_API_BASE_URL;
  }
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    return undefined;
  }
  return DEPLOYED_RECOVERY_API_BASE_URL;
}

/**
 * Fetch directory meetings from recovery-api. Network/availability failures are
 * swallowed to an empty list (mirroring the prior fetch-then-fallback behavior of
 * the forked external sources) so discovery degrades rather than crashing.
 */
export async function fetchDirectoryMeetings(
  input: DirectorySearchInput,
  caller: DirectoryCaller,
  deps: DirectoryClientDeps = {},
): Promise<DirectoryMeeting[]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const baseUrl = deps.baseUrl ?? resolveBaseUrl();
  const apiKey = deps.apiKey ?? process.env.RECOVERY_PLATFORM_API_KEY;

  if (!baseUrl || !apiKey) {
    logger.error(
      "recovery-api directory not configured (missing RECOVERY_API_BASE_URL or RECOVERY_PLATFORM_API_KEY)",
    );
    return [];
  }

  const url = `${baseUrl.replace(/\/$/, "")}/findMeetings`;
  try {
    const response = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Key": apiKey,
        "X-App-Id": HOMEGROUPS_APP_ID,
        "X-User-Uid": caller.uid,
        "X-User-Email": caller.email ?? "",
      },
      body: JSON.stringify({ data: input }),
      signal: AbortSignal.timeout(DIRECTORY_TIMEOUT_MS),
    });

    if (!response.ok) {
      logger.error(
        "recovery-api findMeetings returned non-OK",
        response.status,
      );
      return [];
    }

    const json = (await response.json()) as {
      result?: { meetings?: DirectoryMeeting[] };
    };
    return json.result?.meetings ?? [];
  } catch (error) {
    logFailure("recovery-api findMeetings call failed", error);
    return [];
  }
}
