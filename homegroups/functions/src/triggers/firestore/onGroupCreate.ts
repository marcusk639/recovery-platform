import * as functions from "firebase-functions";
import * as functionsV1 from "firebase-functions/v1";
import { MAPS_V1_SECRETS } from "../../utils/v1Secrets";
import * as admin from "firebase-admin";
import * as geofire from "geofire-common";
import { db } from "../../utils/firebase";
import { generateMeetingHash } from "../../utils/meetings";
import {
  formatMeetingForFirestore,
  findRelevantMeetings,
} from "../../utils/meetingUtils";
import { Meeting } from "../../entities/Meeting";
import { logFailure } from "../../utils/logFailure";
import * as logger from "firebase-functions/logger";

// Triggered when a new group document is created
export const onGroupCreateSetGeolocation = functionsV1
  .runWith({ secrets: MAPS_V1_SECRETS })
  .firestore
  .document("groups/{groupId}")
  .onCreate(async (snapshot, context) => {
    const groupId = context.params.groupId;
    const groupData = snapshot.data();

    if (!groupData?.lat || !groupData?.lng) {
      logger.info(
        `Group ${groupId} created without coordinates. Skipping geohash.`
      );
      return null;
    }

    try {
      const lat = Number(groupData.lat);
      const lng = Number(groupData.lng);
      const geohash = geofire.geohashForLocation([lat, lng]);

      logger.info(`Generated geohash ${geohash} for new group ${groupId}`);

      await snapshot.ref.update({
        geohash: geohash,
        lat: lat, // Ensure numeric
        lng: lng, // Ensure numeric
      });
      return { success: true, geohash };
    } catch (error) {
      logFailure(`Error setting geohash for group ${groupId}:`, error);
      return null; // Don't block other potential triggers
    }
  });

// Triggered when a new group document is created
export const onGroupCreateFetchMeetings = functionsV1.firestore
  .document("groups/{groupId}")
  .onCreate(async (snapshot, context) => {
    const groupId = context.params.groupId;
    const groupData = snapshot.data();

    logger.info(
      `New group created: ${groupId}. Checking for nearby meetings...`
    );

    if (!groupData?.lat || !groupData?.lng) {
      logger.warn(
        `Group ${groupId} does not have location data, skipping meeting fetch.`
      );
      return null;
    }
    // Only fetch for AA groups initially, expand later if needed
    if (groupData.type !== "AA") {
      logger.info(`Group ${groupId} is not type AA, skipping meeting fetch.`);
      return null;
    }

    try {
      const { getAAMeetings } = require("../api/api"); // Relative path to api
      const latitude = Number(groupData.lat);
      const longitude = Number(groupData.lng);
      const meetingsResponse = await getAAMeetings(latitude, longitude);

      logger.info(
        `Fetched ${
          meetingsResponse.meetings?.length || 0
        } meetings from Meeting Guide API near group ${groupId}`
      );

      const relevantMeetings = findRelevantMeetings(
        meetingsResponse.meetings || [],
        groupData
      );
      logger.info(
        `Found ${relevantMeetings.length} meetings relevant to group ${groupId}`
      );

      if (relevantMeetings.length === 0) {
        return null;
      }

      const batch = db.batch();
      let meetingsCreated = 0;
      const meetingsCollection = db.collection("meetings");

      for (const meeting of relevantMeetings) {
        const formattedMeeting = formatMeetingForFirestore(meeting);
        // Use a consistent hashing function if available, otherwise use API ID or generate one
        const meetingId = generateMeetingHash(formattedMeeting as Meeting);

        if (meetingId !== meeting.id) {
          throw new Error(
            `Meeting ID mismatch for ${meeting.name}. Expected ${meeting.id}, got ${meetingId}`
          );
        }

        const meetingDocRef = meetingsCollection.doc(meetingId);

        // Check if meeting already exists (basic check)
        // A more robust check might query based on key properties
        const existingDoc = await meetingDocRef.get();
        if (!existingDoc.exists) {
          batch.set(meetingDocRef, {
            ...formattedMeeting,
            groupId: groupId,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            addedBy: "system", // Indicate source
            verified: true, // Assume verified from source initially
          });
          meetingsCreated++;
        }
      }

      if (meetingsCreated > 0) {
        await batch.commit();
        logger.info(
          `Created ${meetingsCreated} meeting documents for group ${groupId}`
        );
        await snapshot.ref.update({
          meetingCount: admin.firestore.FieldValue.increment(meetingsCreated),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } else {
        logger.info(
          `No new relevant meetings found to add for group ${groupId}`
        );
      }

      return { success: true, meetingsCreated };
    } catch (error) {
      logFailure(
        `Error in onGroupCreateFetchMeetings for group ${groupId}:`,
        error
      );
      return null;
    }
  });
