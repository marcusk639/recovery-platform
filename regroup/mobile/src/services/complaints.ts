import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  updateDoc,
  where,
  writeBatch,
} from "@react-native-firebase/firestore";
import * as crud from "./crud";
import { firestore } from "../../firebase-setup";
import { House } from "../entities/House";
import cloneDeep from "lodash/cloneDeep";
import { Complaint } from "../entities/Complaint";

const complaintsCollection = collection(firestore, "complaints");
const houseCollection = collection(firestore, "houses");

export const createComplaint = (complaint: Complaint) => {
  return crud.create<Complaint>(complaintsCollection, complaint, complaint.id);
};

export const removeComplaint = async (_house: House, complaint: Complaint) => {
  const batch = writeBatch(firestore);
  const complaints = cloneDeep(_house.complaints);
  delete complaints[complaint.id];
  const house: House = { ..._house, complaints: { ...complaints } };
  // Hardened 2026-07-05: batch.set() rewrote the same complaint document back
  // instead of deleting it — "Remove" disappeared the item from the house's
  // embedded list view but the standalone collection doc persisted untouched.
  // Also scoped the house update to just the changed field instead of
  // blind-writing the full client-side house snapshot, which risked
  // clobbering concurrent edits from other admins.
  batch.delete(doc(complaintsCollection, complaint.id));
  batch.update(doc(houseCollection, house.id), { complaints: house.complaints });
  await batch.commit();
  return house;
};

/**
 * Owner decision OD-7: complaints are confidential. They are filed into
 * complaints/{id} (the rules let only house staff and the complainant read
 * one), never into houses/{id}.complaints, which every resident can read.
 * `plaintiff` is the filer's auth uid (the create rule checks it); `guestId`
 * names their resident record when they have one.
 */
export interface NewComplaint {
  id: string;
  houseId: string;
  plaintiffUid: string;
  guestId?: string;
  plaintiffType: Complaint["plaintiffType"];
  description: string;
  now: string;
}

export async function fileComplaint(c: NewComplaint): Promise<void> {
  const complaint = {
    id: c.id,
    houseId: c.houseId,
    plaintiff: c.plaintiffUid,
    ...(c.guestId ? { guestId: c.guestId } : {}),
    plaintiffType: c.plaintiffType,
    description: c.description,
    reply: "",
    createdAt: c.now,
    updatedAt: c.now,
  } as unknown as Complaint;
  await createComplaint(complaint);
}

const toComplaints = (snap: { docs: Array<{ id: string; data: () => unknown }> }) =>
  snap.docs.map((d) => ({ ...(d.data() as Complaint), id: d.id }));

/** Every complaint filed in the house: house staff only (rules). */
export async function listHouseComplaints(houseId: string): Promise<Complaint[]> {
  return toComplaints(
    await getDocs(query(complaintsCollection, where("houseId", "==", houseId)))
  );
}

/** The caller's own complaints in the house: what a resident may read. */
export async function listMyComplaints(houseId: string, uid: string): Promise<Complaint[]> {
  return toComplaints(
    await getDocs(
      query(
        complaintsCollection,
        where("houseId", "==", houseId),
        where("plaintiff", "==", uid)
      )
    )
  );
}

/** Staff reply; touches only the reply and its time. */
export async function replyToComplaint(id: string, reply: string, now: string): Promise<void> {
  await updateDoc(doc(complaintsCollection, id), { reply, updatedAt: now });
}

/** Staff removal of a complaint filed in the collection. */
export async function deleteComplaint(id: string): Promise<void> {
  await deleteDoc(doc(complaintsCollection, id));
}
