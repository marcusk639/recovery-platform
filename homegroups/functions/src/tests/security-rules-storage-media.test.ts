/**
 * Storage Security Rules Tests — chat and DM media
 *
 * Run with: npm run test:rules:storage
 * Requires the Storage and Firestore emulators (both started by the script):
 * the chat_media and dm_media rules read Firestore through cross-service rules.
 */

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import * as fs from "fs";
import * as path from "path";

let testEnv: RulesTestEnvironment;

// Cross-service rules read Firestore under the emulators' own project (the
// project emulators:exec runs as), so both services use it here.
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? "recovery-connect-test";

function hostPort(value: string | undefined, fallback: string) {
  const [host, port] = (value ?? fallback).split(":");
  return { host, port: Number(port) };
}

function getAuthenticatedContext(
  uid: string,
  claims: Record<string, any> = {},
) {
  return testEnv.authenticatedContext(uid, claims);
}

function getUnauthenticatedContext() {
  return testEnv.unauthenticatedContext();
}

beforeAll(async () => {
  const rulesPath = path.join(__dirname, "../../../storage.rules");
  const rules = fs.readFileSync(rulesPath, "utf8");

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules,
      ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, "localhost:9199"),
    },
    firestore: hostPort(process.env.FIRESTORE_EMULATOR_HOST, "localhost:8080"),
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

// Chat and DM images. The rules look up group membership (members/{groupId}_{uid})
// and DM participants (direct_message_threads/{threadId}) in Firestore, and
// cross-service reads use the emulators' own project, so these fixtures are
// seeded under PROJECT_ID with ids unique to this suite (Firestore is shared
// with security-rules.test.ts, so this suite never clears it).
const chatGroupId = "stg-chat-group";
const dmThreadId = "stg-dm-thread";
const MAX_MEDIA_BYTES = 15 * 1024 * 1024;
const IMAGE = { contentType: "image/jpeg" };

let uploadCounter = 0;
// Every upload gets a fresh object name: Storage treats an overwrite as a
// create, so a reused name would make the overwrite refusal pass by accident.
function mediaName(uid: string) {
  uploadCounter += 1;
  return `${uid}_${Date.now()}_${uploadCounter}.jpg`;
}

function bytes(size = 16) {
  return Buffer.alloc(size, 1);
}

describe("Chat and DM media", () => {
  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await db
        .collection("members")
        .doc(`${chatGroupId}_stg-doc-member`)
        .set({ groupId: chatGroupId, userId: "stg-doc-member", isAdmin: false });
      await db
        .collection("direct_message_threads")
        .doc(dmThreadId)
        .set({ participants: ["stg-dm-a", "stg-dm-b"] });
      const storage = context.storage();
      await storage
        .ref(`chat_media/${chatGroupId}/seed_image.jpg`)
        .put(bytes(), IMAGE);
      await storage.ref(`dm_media/${dmThreadId}/seed_image.jpg`).put(bytes(), IMAGE);
    });
  });

  describe("/chat_media/{groupId}/{fileName}", () => {
    const claimsMember = () =>
      getAuthenticatedContext("stg-claims-member", {
        memberGroups: [chatGroupId],
      }).storage();
    const docMember = () => getAuthenticatedContext("stg-doc-member").storage();
    const outsider = () =>
      getAuthenticatedContext("stg-outsider", {
        memberGroups: ["some-other-group"],
      }).storage();
    const chatRef = (storage: any, name: string) =>
      storage.ref(`chat_media/${chatGroupId}/${name}`);

    it("allows a member (claims) to upload an image named with their uid", async () => {
      const s = claimsMember();
      await assertSucceeds(
        chatRef(s, mediaName("stg-claims-member")).put(bytes(), IMAGE),
      );
    });

    it("allows a member with only a members doc (no claims) to upload", async () => {
      const s = docMember();
      await assertSucceeds(
        chatRef(s, mediaName("stg-doc-member")).put(bytes(), IMAGE),
      );
    });

    it("denies upload by a signed-in non-member", async () => {
      const s = outsider();
      await assertFails(chatRef(s, mediaName("stg-outsider")).put(bytes(), IMAGE));
    });

    it("denies upload under another user's uid prefix", async () => {
      const s = claimsMember();
      await assertFails(chatRef(s, mediaName("stg-doc-member")).put(bytes(), IMAGE));
    });

    it("denies upload of 15 MB or more", async () => {
      const s = claimsMember();
      await assertFails(
        chatRef(s, mediaName("stg-claims-member")).put(
          bytes(MAX_MEDIA_BYTES),
          IMAGE,
        ),
      );
    });

    it("allows an image just under 15 MB", async () => {
      const s = claimsMember();
      await assertSucceeds(
        chatRef(s, mediaName("stg-claims-member")).put(
          bytes(MAX_MEDIA_BYTES - 1),
          IMAGE,
        ),
      );
    });

    it("denies upload of a non-image content type", async () => {
      const s = claimsMember();
      await assertFails(
        chatRef(s, mediaName("stg-claims-member")).put(bytes(), {
          contentType: "application/pdf",
        }),
      );
    });

    it("denies overwriting an existing object", async () => {
      const s = claimsMember();
      const name = mediaName("stg-claims-member");
      await assertSucceeds(chatRef(s, name).put(bytes(), IMAGE));
      await assertFails(chatRef(s, name).put(bytes(), IMAGE));
    });

    it("denies upload by an unauthenticated user", async () => {
      const s = getUnauthenticatedContext().storage();
      await assertFails(chatRef(s, mediaName("anon")).put(bytes(), IMAGE));
    });

    it("allows members (claims or members doc) to read", async () => {
      await assertSucceeds(chatRef(claimsMember(), "seed_image.jpg").getDownloadURL());
      await assertSucceeds(chatRef(docMember(), "seed_image.jpg").getDownloadURL());
    });

    it("denies read by a non-member or an unauthenticated user", async () => {
      await assertFails(chatRef(outsider(), "seed_image.jpg").getDownloadURL());
      await assertFails(
        chatRef(getUnauthenticatedContext().storage(), "seed_image.jpg").getDownloadURL(),
      );
    });
  });

  describe("/dm_media/{threadId}/{fileName}", () => {
    const participant = () => getAuthenticatedContext("stg-dm-a").storage();
    const nonParticipant = () =>
      getAuthenticatedContext("stg-dm-c", { memberGroups: [chatGroupId] }).storage();
    const dmRef = (storage: any, name: string, thread = dmThreadId) =>
      storage.ref(`dm_media/${thread}/${name}`);

    it("allows a participant to upload an image named with their uid", async () => {
      await assertSucceeds(
        dmRef(participant(), mediaName("stg-dm-a")).put(bytes(), IMAGE),
      );
    });

    it("denies upload by a signed-in non-participant", async () => {
      await assertFails(
        dmRef(nonParticipant(), mediaName("stg-dm-c")).put(bytes(), IMAGE),
      );
    });

    it("denies upload under the other participant's uid prefix", async () => {
      await assertFails(
        dmRef(participant(), mediaName("stg-dm-b")).put(bytes(), IMAGE),
      );
    });

    it("denies oversize, non-image and overwrite uploads", async () => {
      const s = participant();
      await assertFails(
        dmRef(s, mediaName("stg-dm-a")).put(bytes(MAX_MEDIA_BYTES), IMAGE),
      );
      await assertFails(
        dmRef(s, mediaName("stg-dm-a")).put(bytes(), { contentType: "text/plain" }),
      );
      const name = mediaName("stg-dm-a");
      await assertSucceeds(dmRef(s, name).put(bytes(), IMAGE));
      await assertFails(dmRef(s, name).put(bytes(), IMAGE));
    });

    it("denies upload into a thread that does not exist", async () => {
      await assertFails(
        dmRef(participant(), mediaName("stg-dm-a"), "stg-no-such-thread").put(
          bytes(),
          IMAGE,
        ),
      );
    });

    it("denies upload by an unauthenticated user", async () => {
      const s = getUnauthenticatedContext().storage();
      await assertFails(dmRef(s, mediaName("anon")).put(bytes(), IMAGE));
    });

    it("allows a participant to read", async () => {
      await assertSucceeds(dmRef(participant(), "seed_image.jpg").getDownloadURL());
    });

    it("denies read by a non-participant or an unauthenticated user", async () => {
      await assertFails(dmRef(nonParticipant(), "seed_image.jpg").getDownloadURL());
      await assertFails(
        dmRef(getUnauthenticatedContext().storage(), "seed_image.jpg").getDownloadURL(),
      );
    });
  });
});
