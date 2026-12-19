import { db } from "../../utils/firebase";

/**
 * Sets groups/{groupId}.memberCount to the number of members docs for the
 * group. Joining and leaving write only the members doc (the groups rule lets
 * only admins update a group), so onMemberWrite calls this on every join and
 * leave. Counting and writing in one transaction keeps two joins at once from
 * leaving a stale count; nothing is written when the count is already right.
 */
export async function syncGroupMemberCount(groupId: string): Promise<void> {
  const groupRef = db.collection("groups").doc(groupId);
  const membersCount = db
    .collection("members")
    .where("groupId", "==", groupId)
    .count();

  await db.runTransaction(async (tx) => {
    const counted = (await tx.get(membersCount)).data().count;
    const group = await tx.get(groupRef);
    if (!group.exists) return;
    if (group.data()?.memberCount === counted) return;
    tx.update(groupRef, { memberCount: counted });
  });
}
