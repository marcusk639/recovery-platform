import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import { db } from "../utils/firebase";
import { validateData } from "../utils/callableWrapper";
import {
  PublicGroupFields,
  isPubliclyListed,
  pickPublicGroupFields,
  rateLimitSignedOut,
} from "../utils/publicGroupSearch";

const DEFAULT_LIMIT = 20;
// Onboarding (GroupSearchOnboarding) asks for 50, as the signed-in search allows.
const MAX_LIMIT = 50;
const PREFIX_END = "";

const searchText = z.string().trim().min(2).max(100);

const searchGroupsByNameSchema = z
  .object({
    name: searchText.optional(),
    location: searchText.optional(),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
  })
  .refine((d) => d.name !== undefined || d.location !== undefined, {
    message: "A name or a location is required.",
  });

type GroupMap = Map<string, Record<string, unknown>>;

/** The case variants the app's GroupModel.searchGroups tries, in order. */
function caseVariants(text: string): string[] {
  const title = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  return [...new Set([text, text.toLowerCase(), title])];
}

async function prefixMatches(text: string, limit: number): Promise<GroupMap> {
  const found: GroupMap = new Map();
  for (const variant of caseVariants(text)) {
    if (found.size >= limit) break;
    const snapshot = await db
      .collection("groups")
      .orderBy("name")
      .startAt(variant)
      .endAt(variant + PREFIX_END)
      .limit(limit - found.size)
      .get();
    for (const doc of snapshot.docs) {
      if (!found.has(doc.id)) found.set(doc.id, doc.data());
    }
  }
  return found;
}

async function cityMatches(city: string, limit: number): Promise<GroupMap> {
  const snapshot = await db
    .collection("groups")
    .where("city", "==", city)
    .limit(limit)
    .get();
  return new Map(snapshot.docs.map((doc) => [doc.id, doc.data()]));
}

function inLocation(data: Record<string, unknown>, location: string): boolean {
  const needle = location.toLowerCase();
  return ["city", "state", "zip", "location"].some((field) =>
    String(data[field] ?? "")
      .toLowerCase()
      .includes(needle),
  );
}

/**
 * searchGroupsByName — the app's name and location-text group search, for a
 * caller who isn't signed in yet (onboarding). Signed-out clients can't query
 * `groups` directly, so this runs the same queries with the Admin SDK and
 * returns only public fields, skipping groups whose public profile is off.
 */
export const searchGroupsByName = onCall(
  async (request: CallableRequest<unknown>): Promise<PublicGroupFields[]> => {
    await rateLimitSignedOut(request, "searchGroupsByName");
    const {
      name,
      location,
      limit = DEFAULT_LIMIT,
    } = validateData(searchGroupsByNameSchema, request.data);

    try {
      let groups: GroupMap;
      if (name !== undefined) {
        groups = await prefixMatches(name, limit);
        if (location !== undefined) {
          groups = new Map(
            [...groups].filter(([, data]) => inLocation(data, location)),
          );
        }
      } else {
        groups = new Map([
          ...(await prefixMatches(location!, limit)),
          ...(await cityMatches(location!, limit)),
        ]);
      }

      return [...groups]
        .filter(([, data]) => isPubliclyListed(data))
        .slice(0, limit)
        .map(([id, data]) => pickPublicGroupFields(data, id));
    } catch (err) {
      logger.error("searchGroupsByName failed", err);
      throw new HttpsError("internal", "Unable to search groups.");
    }
  },
);
