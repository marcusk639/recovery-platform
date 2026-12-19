/**
 * Firestore rules for the outgoing treasurer completing a handoff when they
 * aren't a group admin (owner decision, 2026-12-18): the batch that marks
 * their accepted handoff completed may move the position they hold to the
 * incoming treasurer, and nothing else.
 *
 * Runs in the Firestore emulator (npm run test:rules). The file name keeps it
 * out of a plain `npm test` (jest.config.js), and its own projectId keeps its
 * clearFirestore() away from security-rules.test.ts.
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

const as = (uid: string, claims: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(uid, claims).firestore();

const seed = (docs: Record<string, Record<string, unknown>>) =>
  testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [docPath, data] of Object.entries(docs)) {
      await db.doc(docPath).set(data);
    }
  });

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "homegroups-treasurer-handoff-test",
    firestore: {
      rules: fs.readFileSync(
        path.join(__dirname, "../../../firestore.rules"),
        "utf8",
      ),
      host: "localhost",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe("servicePositions: the outgoing treasurer completes a handoff", () => {
  const HANDOFF = "groups/g1/treasurerHandoffs/h1";
  const POSITION = "groups/g1/servicePositions/p1";

  const handoff = (fields: Record<string, unknown> = {}) => ({
    groupId: "g1",
    positionId: "p1",
    previousTreasurerId: "out",
    previousTreasurerName: "Out",
    newTreasurerId: "in",
    newTreasurerName: "In",
    status: "accepted",
    ...fields,
  });

  const moveTo = (fields: Record<string, unknown> = {}) => ({
    currentHolderId: "in",
    currentHolderName: "In",
    termStartDate: new Date(),
    updatedAt: new Date(),
    lastHandoffId: "h1",
    ...fields,
  });

  // What TreasurerHandoffModel.completeHandoff commits.
  const complete = (
    uid: string,
    position: Record<string, unknown> = moveTo(),
    claims: Record<string, unknown> = { memberGroups: ["g1"] },
  ) => {
    const db = as(uid, claims);
    const batch = db.batch();
    batch.update(db.doc(HANDOFF), {
      status: "completed",
      completedAt: new Date(),
    });
    batch.update(db.doc(POSITION), position);
    return batch.commit();
  };

  beforeEach(async () => {
    await seed({
      "members/g1_out": { groupId: "g1", userId: "out", isTreasurer: true },
      "members/g1_in": { groupId: "g1", userId: "in" },
      "members/g1_admin": { groupId: "g1", userId: "admin", isAdmin: true },
      [HANDOFF]: handoff(),
      [POSITION]: {
        groupId: "g1",
        name: "Treasurer",
        currentHolderId: "out",
        currentHolderName: "Out",
      },
    });
  });

  test("a non-admin outgoing treasurer completes an accepted handoff", async () => {
    await assertSucceeds(complete("out"));
  });

  test("can't move the position without completing the handoff in the same batch", async () => {
    await assertFails(as("out").doc(POSITION).update(moveTo()));
  });

  test("can't complete a handoff the incoming treasurer hasn't accepted", async () => {
    await seed({ [HANDOFF]: handoff({ status: "pending" }) });
    await assertFails(complete("out"));
  });

  test("can't move the position to anyone but the incoming treasurer", async () => {
    await assertFails(
      complete(
        "out",
        moveTo({ currentHolderId: "someone", currentHolderName: "X" }),
      ),
    );
  });

  test("can't change other position fields in the same write", async () => {
    await assertFails(complete("out", moveTo({ name: "President" })));
  });

  test("can't use a handoff for a different position", async () => {
    await seed({ [HANDOFF]: handoff({ positionId: "p2" }) });
    await assertFails(complete("out"));
  });

  test("can't hand off a position the treasurer doesn't hold", async () => {
    await seed({
      [POSITION]: {
        groupId: "g1",
        name: "Treasurer",
        currentHolderId: "admin",
      },
    });
    await assertFails(complete("out"));
  });

  test("another member can't move the position with the handoff's id", async () => {
    await assertFails(complete("in"));
  });

  test("a non-admin can't otherwise update the position", async () => {
    await assertFails(
      as("out", { memberGroups: ["g1"] })
        .doc(POSITION)
        .update({ currentHolderName: "Renamed" }),
    );
  });

  test("a group admin still updates the position directly", async () => {
    await assertSucceeds(
      as("admin", { memberGroups: ["g1"], adminGroups: ["g1"] })
        .doc(POSITION)
        .update({ currentHolderId: "in", currentHolderName: "In" }),
    );
  });
});
