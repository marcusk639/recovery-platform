import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit as limitTo,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import { firestore } from '../../firebase-setup';
import { FinancialRecord } from '../entities/oxford/FinancialRecord';
import { logException } from '../util/logging';
import { CONTENT_FIELDS, pickFields, signedInUid } from './financialRecordFields';

function recordsRef(houseId: string) {
  return collection(doc(collection(firestore, 'houses'), houseId), 'financial-records');
}

export async function getFinancialRecords(
  houseId: string,
  limit = 20,
): Promise<FinancialRecord[]> {
  try {
    const snap = await getDocs(
      query(recordsRef(houseId), orderBy('period', 'desc'), limitTo(limit)),
    );
    return snap.docs.map(d => ({ ...d.data(), id: d.id } as FinancialRecord));
  } catch (error) {
    logException(error);
    throw new Error('Failed to load financial records');
  }
}

export async function getFinancialRecord(
  houseId: string,
  recordId: string,
): Promise<FinancialRecord | null> {
  try {
    const snapshot = await getDoc(doc(recordsRef(houseId), recordId));
    return snapshot.exists()
      ? ({ ...snapshot.data(), id: snapshot.id } as FinancialRecord)
      : null;
  } catch (error) {
    logException(error);
    throw new Error('Failed to load financial record');
  }
}

export async function createFinancialRecord(
  houseId: string,
  record: Omit<FinancialRecord, 'id'>,
): Promise<FinancialRecord> {
  try {
    // D27: only the record's fields; the signed-in account submits and edits it.
    const uid = signedInUid();
    const ref = doc(recordsRef(houseId));
    const created = {
      ...pickFields(record as unknown as Record<string, unknown>, [
        ...CONTENT_FIELDS,
        'houseId',
        'status',
      ]),
      submittedBy: uid,
      lastEditedBy: uid,
      approvedByVote: false,
      id: ref.id,
    } as unknown as FinancialRecord;
    await setDoc(ref, created);
    return created;
  } catch (error) {
    logException(error);
    throw new Error('Failed to create financial record');
  }
}

export async function updateFinancialRecord(
  houseId: string,
  recordId: string,
  data: Partial<FinancialRecord>,
): Promise<void> {
  try {
    // D27: content fields and status only; every edit names its editor, and a
    // submit names the submitter. A draft keeps its submitter.
    const uid = signedInUid();
    const update: Record<string, unknown> = {
      ...pickFields(data as Record<string, unknown>, [...CONTENT_FIELDS, 'status']),
      ...(data.status === 'submitted' ? { submittedBy: uid } : {}),
      lastEditedBy: uid,
    };
    await updateDoc(doc(recordsRef(houseId), recordId), update);
  } catch (error) {
    logException(error);
    throw new Error('Failed to update financial record');
  }
}

export async function submitForApproval(
  houseId: string,
  recordId: string,
): Promise<void> {
  try {
    const uid = signedInUid();
    await updateDoc(doc(recordsRef(houseId), recordId), {
      status: 'submitted',
      submittedAt: new Date().toISOString(),
      submittedBy: uid,
      lastEditedBy: uid,
    });
  } catch (error) {
    logException(error);
    throw new Error('Failed to submit record for approval');
  }
}

/**
 * Approves a submitted record as the signed-in account (D27: the rules require
 * approvedBy to be the caller). `_userId` is kept for callers and ignored.
 */
export async function approveRecord(
  houseId: string,
  recordId: string,
  _userId?: string,
): Promise<void> {
  try {
    await updateDoc(doc(recordsRef(houseId), recordId), {
      status: 'approved',
      approvedBy: signedInUid(),
      approvedAt: new Date().toISOString(),
    });
  } catch (error) {
    logException(error);
    throw new Error('Failed to approve financial record');
  }
}

export async function rejectRecord(
  houseId: string,
  recordId: string,
  reason: string,
): Promise<void> {
  try {
    // D27: a rejection names its rejector and time.
    await updateDoc(doc(recordsRef(houseId), recordId), {
      status: 'rejected',
      rejectionReason: reason,
      rejectedBy: signedInUid(),
      rejectedAt: new Date().toISOString(),
    });
  } catch (error) {
    logException(error);
    throw new Error('Failed to reject financial record');
  }
}

export async function getCurrentWeekRecord(
  houseId: string,
): Promise<FinancialRecord | null> {
  try {
    const now = new Date();
    const day = now.getDay();
    const monday = new Date(now);
    monday.setDate(now.getDate() - (day === 0 ? 6 : day - 1));
    const weekStart = monday.toISOString().slice(0, 10);

    const snap = await getDocs(
      query(recordsRef(houseId), where('period', '==', weekStart), limitTo(1)),
    );
    return snap.empty
      ? null
      : ({ ...snap.docs[0].data(), id: snap.docs[0].id } as FinancialRecord);
  } catch (error) {
    logException(error);
    throw new Error('Failed to load current week record');
  }
}

export async function getPreviousWeekRecord(
  houseId: string,
): Promise<FinancialRecord | null> {
  try {
    const now = new Date();
    const day = now.getDay();
    const monday = new Date(now);
    monday.setDate(now.getDate() - (day === 0 ? 6 : day - 1) - 7);
    const weekStart = monday.toISOString().slice(0, 10);

    const snap = await getDocs(
      query(recordsRef(houseId), where('period', '==', weekStart), limitTo(1)),
    );
    return snap.empty
      ? null
      : ({ ...snap.docs[0].data(), id: snap.docs[0].id } as FinancialRecord);
  } catch (error) {
    logException(error);
    throw new Error('Failed to load previous week record');
  }
}

/**
 * The week's EES assessments, in CENTS for the treasury record's income lines.
 * ees-records store dollars (EESTracker shows amount.toFixed(2)), so the sum is
 * converted here; added unconverted, $100.00 of EES read as $1.00.
 */
export async function getEESIncomeForWeek(
  houseId: string,
  weekStart: string,
): Promise<number> {
  try {
    const snap = await getDocs(
      query(
        collection(firestore, 'ees-records'),
        where('houseId', '==', houseId),
        where('weekStart', '==', weekStart),
      ),
    );
    const dollars = snap.docs.reduce((sum, d) => sum + (d.data().amount ?? 0), 0);
    return Math.round(dollars * 100);
  } catch (error) {
    logException(error);
    return 0;
  }
}
