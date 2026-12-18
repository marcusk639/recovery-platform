import { CallableRequest } from "firebase-functions/v2/https";
import { enforceRateLimit, callerKey } from "./rateLimit";

/** The group fields a group search may return to anyone, signed in or not. */
export interface PublicGroupFields {
  id: string;
  name: string;
  type: string;
  placeName?: string;
  city?: string;
  state?: string;
  isClaimed: boolean;
}

export function pickPublicGroupFields(
  data: Record<string, unknown>,
  id: string,
): PublicGroupFields {
  return {
    id,
    name: (data.name as string) ?? "",
    type: (data.type as string) ?? "",
    placeName: data.placeName as string | undefined,
    city: data.city as string | undefined,
    state: data.state as string | undefined,
    isClaimed: data.isClaimed === true,
  };
}

/** Groups are public unless an admin turned the public profile off. */
export function isPubliclyListed(data: Record<string, unknown>): boolean {
  return data.publicProfileEnabled !== false;
}

/**
 * Group search runs before sign-in (onboarding), so signed-out callers are
 * rate-limited by address, as getPublicGroupProfile is.
 */
export async function rateLimitSignedOut(
  request: CallableRequest<unknown>,
  callable: string,
): Promise<void> {
  if (request.auth) return;
  await enforceRateLimit(`${callable}:${callerKey(request)}`);
}
