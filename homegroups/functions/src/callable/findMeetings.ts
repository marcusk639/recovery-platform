import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {
  getCustomMeetings,
  getAlcoholicsAnonymousMeetings,
} from "../utils/meetings"; // Assuming meetings utils are one level up
import { Meeting, MeetingSearchCriteria } from "../entities/Meeting";
import { fetchDirectoryMeetings } from "../api/recoveryApi";
import { mergeDirectoryMeetings } from "../utils/mergeDirectoryMeetings";
import {
  directoryDayName,
  mapDirectoryToSerialized,
} from "../utils/directoryMapping";
import { requireAuth } from "../utils/callableWrapper";
import { logFailure } from "../utils/logFailure";
import { RUNTIME_SECRET_NAMES } from "../utils/runtimeSecrets";

// recovery-api service key. The non-secret base URL is read from the
// RECOVERY_API_BASE_URL env var inside the recoveryApi client.
const RECOVERY_PLATFORM_API_KEY = defineSecret("RECOVERY_PLATFORM_API_KEY");

// Define input type again for clarity within this file
interface MeetingSearchInput {
  filters?: {
    date: string;
    location: {
      lat: number;
      lng: number;
    };
    day?: string;
    type?: MeetingTypeFilters;
  };
  criteria?: MeetingSearchCriteria;
}

// Define filter type again
export type MeetingTypeFilters =
  | "AA"
  | "NA"
  | "AL-ANON"
  | "Religious"
  | "Custom"
  | "all"
  | "Celebrate Recovery";

const MEETING_TYPE_FILTERS: readonly MeetingTypeFilters[] = [
  "AA",
  "NA",
  "AL-ANON",
  "Religious",
  "Custom",
  "all",
  "Celebrate Recovery",
];

/**
 * Validates and normalizes raw `request.data` for findMeetings. Replaces the
 * prior unchecked `request.data as MeetingSearchInput` cast (B1 hardening).
 * Throws HttpsError("invalid-argument") on malformed input so bad requests fail
 * fast rather than flowing untyped into the handler.
 */
function validateFindMeetingsInput(data: unknown): MeetingSearchInput {
  if (typeof data !== "object" || data === null) {
    throw new HttpsError("invalid-argument", "Request data must be an object.");
  }

  const { filters, criteria } = data as Record<string, unknown>;

  if (typeof filters !== "object" || filters === null) {
    throw new HttpsError(
      "invalid-argument",
      "filters are required for meeting search.",
    );
  }
  const f = filters as Record<string, unknown>;

  if (typeof f.location !== "object" || f.location === null) {
    throw new HttpsError(
      "invalid-argument",
      "filters.location is required and must contain lat and lng.",
    );
  }
  const { lat, lng } = f.location as Record<string, unknown>;
  if (
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    typeof lng !== "number" ||
    !Number.isFinite(lng)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "filters.location.lat and filters.location.lng must be finite numbers.",
    );
  }

  let type: MeetingTypeFilters = "all";
  if (f.type !== undefined) {
    if (
      typeof f.type !== "string" ||
      !MEETING_TYPE_FILTERS.includes(f.type as MeetingTypeFilters)
    ) {
      throw new HttpsError(
        "invalid-argument",
        `filters.type must be one of: ${MEETING_TYPE_FILTERS.join(", ")}.`,
      );
    }
    type = f.type as MeetingTypeFilters;
  }

  if (f.day !== undefined && typeof f.day !== "string") {
    throw new HttpsError(
      "invalid-argument",
      "filters.day must be a string when provided.",
    );
  }

  if (
    criteria !== undefined &&
    (typeof criteria !== "object" || criteria === null)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "criteria must be an object when provided.",
    );
  }

  return {
    filters: {
      date: typeof f.date === "string" ? f.date : "",
      location: { lat, lng },
      day: f.day as string | undefined,
      type,
    },
    criteria: criteria as MeetingSearchCriteria | undefined,
  };
}

// Interface for serialized meeting data
export interface SerializedMeeting {
  id: string;
  name: string;
  time: string;
  format: string;
  type: string;
  verified: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
  address?: string;
  city?: string;
  state?: string;
  street?: string;
  zip?: string;
  formattedAddress?: string;
  types?: string;
  lat?: number;
  lng?: number;
  geohash?: string;
  country?: string;
  locationName?: string;
  day?: string;
  online?: boolean;
  link?: string;
  onlineNotes?: string;
  apiId?: string;
  notes?: string;
  locationNotes?: string;
  groupName?: string;
  district?: string;
  timezone?: string;
  venmo?: string;
  square?: string;
  paypal?: string;
  groupId?: string;
  /** "YYYY-MM-DD" an imported directory listing dates from. */
  dataAsOf?: string;
}

// Helper function to serialize Firestore data
function serializeMeeting(meeting: Meeting): SerializedMeeting {
  const serialized: SerializedMeeting = {
    id: meeting.id || "",
    name: meeting.name || "",
    time: meeting.time || "",
    format: meeting.format || "",
    type: meeting.type || "",
    verified: meeting.verified || false,
    addedBy: meeting.addedBy || "",
    createdAt: "",
    updatedAt: "",
    address: meeting.address,
    city: meeting.city,
    state: meeting.state,
    street: meeting.street,
    zip: meeting.zip,
    formattedAddress: meeting.formattedAddress,
    types: meeting.types,
    lat: meeting.lat,
    lng: meeting.lng,
    geohash: meeting.geohash,
    country: meeting.country,
    locationName: meeting.locationName,
    day: meeting.day,
    online: meeting.online,
    link: meeting.link,
    onlineNotes: meeting.onlineNotes,
    apiId: meeting.apiId,
    notes: meeting.notes,
    locationNotes: meeting.locationNotes,
    groupName: meeting.groupName,
    district: meeting.district,
    timezone: meeting.timezone,
    venmo: meeting.venmo,
    square: meeting.square,
    paypal: meeting.paypal,
    groupId: meeting.groupId,
  };

  // Handle timestamps
  try {
    if (meeting.createdAt instanceof Date) {
      serialized.createdAt = meeting.createdAt.toISOString();
    } else if (meeting.createdAt && "toDate" in meeting.createdAt) {
      serialized.createdAt = (meeting.createdAt as any).toDate().toISOString();
    } else {
      serialized.createdAt = new Date().toISOString();
    }

    if (meeting.updatedAt instanceof Date) {
      serialized.updatedAt = meeting.updatedAt.toISOString();
    } else if (meeting.updatedAt && "toDate" in meeting.updatedAt) {
      serialized.updatedAt = (meeting.updatedAt as any).toDate().toISOString();
    } else {
      serialized.updatedAt = new Date().toISOString();
    }
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    logFailure("Error serializing timestamps:", error);
    serialized.createdAt = new Date().toISOString();
    serialized.updatedAt = new Date().toISOString();
  }

  return serialized;
}

/**
 * Resolve the client-supplied `day` filter (a weekday name like "monday", or a
 * numeric "0".."6" string) to the directory's day name. Returns undefined when it
 * isn't a day, so the directory request omits `day` and searches all days.
 * @param {string} dayFilter the client's day filter
 * @return {string | undefined} the day name to search, if any
 */
function resolveDirectoryDay(dayFilter?: string): string | undefined {
  return dayFilter ? directoryDayName(dayFilter) : undefined;
}

const DEFAULT_MAX_DISTANCE_KM = 10;
/** recovery-api rejects a larger radius. */
const DIRECTORY_MAX_RADIUS_METERS = 100_000;

export const findMeetings = onCall(
  // Its own secrets option replaces setGlobalOptions', so the shared list
  // is repeated here to keep every function on the same secrets.
  { secrets: [RECOVERY_PLATFORM_API_KEY, ...RUNTIME_SECRET_NAMES] },
  async (request: CallableRequest) => {
    const uid = requireAuth(request);

    // Validate before the try block so invalid-argument is not rewrapped as internal.
    const meetingInput = validateFindMeetingsInput(request.data);

    const startTime = Date.now();
    logger.info("findMeetings called with request:", {
      hasLocationFilter: Boolean(request.data?.filters?.location),
      criteria: request.data?.criteria,
    });

    try {
      const dayFilter = meetingInput.filters?.day?.toLowerCase();
      const type = meetingInput.filters?.type ?? "all";
      const location = meetingInput.filters!.location;
      const directoryDay = resolveDirectoryDay(dayFilter);

      logger.info("Processing meeting search with:", {
        type,
        dayFilter,
        hasLocation: Boolean(location),
        criteria: meetingInput.criteria,
      });

      // Firestore-backed (homegroups-owned) promises, keyed by source. AA reads both
      // Homegroups' own meetings and the shared directory, and Custom stays native.
      // NA and CR come only from the directory.
      const firestorePromises: Promise<Meeting[]>[] = [];

      // Provider set requested from the directory (single call, filtered client-side).
      let directoryProviders: ReadonlyArray<string> | null = null;

      if (type === "AA") {
        firestorePromises.push(
          getAlcoholicsAnonymousMeetings(
            location,
            meetingInput.criteria,
            dayFilter,
          ),
        );
        directoryProviders = ["AA"];
      } else if (type === "NA") {
        directoryProviders = ["NA"];
      } else if (type === "Custom") {
        firestorePromises.push(
          getCustomMeetings(location, meetingInput.criteria, dayFilter),
        );
      } else if (type === "AL-ANON" || type === "Religious") {
        // Parity: no source — returns empty.
      } else if (type === "Celebrate Recovery") {
        // Parity: standalone "Celebrate Recovery" type currently returns empty.
      } else {
        // type === "all": Firestore AA + Custom, plus directory AA + NA + CR.
        firestorePromises.push(
          getAlcoholicsAnonymousMeetings(
            location,
            meetingInput.criteria,
            dayFilter,
          ),
          getCustomMeetings(location, meetingInput.criteria, dayFilter),
        );
        directoryProviders = ["AA", "NA", "CELEBRATE_RECOVERY"];
      }

      // Make at most ONE directory call (no type filter — filter by provider
      // client-side). On failure the client returns [] so discovery degrades.
      const directoryPromise = directoryProviders
        ? fetchDirectoryMeetings(
            {
              location: { lat: location.lat, lng: location.lng },
              ...(directoryDay !== undefined ? { day: directoryDay } : {}),
              // Without this the directory searches 5 km, narrower than Homegroups' own.
              radiusMeters: Math.min(
                (meetingInput.criteria?.maxDistance ||
                  DEFAULT_MAX_DISTANCE_KM) * 1000,
                DIRECTORY_MAX_RADIUS_METERS,
              ),
            },
            {
              uid,
              email: request.auth?.token?.email,
            },
            { apiKey: RECOVERY_PLATFORM_API_KEY.value() },
          )
        : Promise.resolve([]);

      logger.info(
        `Starting to fetch ${firestorePromises.length} Firestore meeting set(s)` +
          `${directoryProviders ? " + directory" : ""}`,
      );
      const [firestoreResults, directoryResults] = await Promise.all([
        Promise.allSettled(firestorePromises),
        directoryPromise,
      ]);

      const ownMeetings = firestoreResults
        .flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        )
        .map(serializeMeeting);
      // The directory call isn't filtered by type, so only these rows count as results.
      const allowed = new Set(directoryProviders ?? []);
      const directoryMeetings = directoryResults
        .filter((dirMeeting) => allowed.has(dirMeeting.provider))
        .map(mapDirectoryToSerialized);

      // One source failing shouldn't cost a person the meetings another one found,
      // but a failure with nothing to show must not look like "no meetings nearby".
      const failedRead = firestoreResults.find(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      if (failedRead) {
        if (ownMeetings.length === 0 && directoryMeetings.length === 0) {
          throw failedRead.reason;
        }
        logger.error(
          "A Homegroups meeting read failed; returning what the other sources found",
          { error: String(failedRead.reason) },
        );
      }

      const serializedMeetings = mergeDirectoryMeetings(
        ownMeetings,
        directoryMeetings,
      );

      logger.info("Meetings fetched successfully", {
        totalMeetings: serializedMeetings.length,
        meetingTypes: serializedMeetings
          .map((m) => m.type)
          .filter((v, i, a) => a.indexOf(v) === i),
      });

      const endTime = Date.now();
      const duration = (endTime - startTime) / 1000;

      logger.info("Meeting search completed", {
        duration: `${duration} seconds`,
        totalMeetings: serializedMeetings.length,
        firstMeeting: serializedMeetings[0]
          ? {
              id: serializedMeetings[0].id,
              name: serializedMeetings[0].name,
              type: serializedMeetings[0].type,
            }
          : null,
      });

      return serializedMeetings;
    } catch (error) {
      const errorTime = Date.now();
      const errorDuration = (errorTime - startTime) / 1000;

      logger.error("Error in findMeetings:", {
        error:
          error instanceof Error
            ? {
                message: error.message,
                stack: error.stack,
              }
            : String(error),
        duration: `${errorDuration} seconds`,
        request: {
          hasLocationFilter: Boolean(request.data?.filters?.location),
          criteria: request.data?.criteria,
        },
      });

      throw new HttpsError(
        "internal",
        "Error retrieving meetings",
        error instanceof Error ? error.message : String(error),
      );
    }
  },
);
