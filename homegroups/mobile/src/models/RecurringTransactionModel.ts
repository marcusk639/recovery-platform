import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import type {
  RecurringTransaction,
  RecurrenceFrequency,
} from '../types/domain/recurring-transaction';

const recurring = () => collection(getFirestore(), 'recurring_transactions');

/** What the app supplies for a new recurring transaction. */
export interface NewRecurringTransaction {
  groupId: string;
  type: 'income' | 'expense';
  amount: number;
  description: string;
  category: string;
  frequency: RecurrenceFrequency;
  startDate: Date;
}

/**
 * Maps document data to the domain type. Timestamps become ISO strings; a
 * missing createdAt/updatedAt reads as now, a missing nextDate throws.
 */
function toRecurring(d: any, id: string): RecurringTransaction {
  return {
    id,
    groupId: d.groupId,
    type: d.type,
    amount: d.amount,
    description: d.description,
    category: d.category,
    frequency: d.frequency as RecurrenceFrequency,
    nextDate: d.nextDate.toDate().toISOString(),
    dayOfMonth: d.dayOfMonth,
    isActive: d.isActive,
    createdBy: d.createdBy,
    createdAt: d.createdAt?.toDate().toISOString() ?? new Date().toISOString(),
    updatedAt: d.updatedAt?.toDate().toISOString() ?? new Date().toISOString(),
  };
}

/**
 * Recurring transaction model — Firestore data access for
 * `recurring_transactions/{id}`. Slices must not call Firestore directly.
 * Errors propagate unchanged.
 */
export class RecurringTransactionModel {
  /** A group's recurring transactions, soonest nextDate first. */
  static async getByGroup(groupId: string): Promise<RecurringTransaction[]> {
    const snap = await getDocs(
      query(
        recurring(),
        where('groupId', '==', groupId),
        orderBy('nextDate', 'asc'),
      ),
    );
    return snap.docs.map(item => toRecurring(item.data(), item.id));
  }

  /**
   * Writes an active transaction under a fresh auto id, stamping createdAt
   * and updatedAt with the same Timestamp.now(). Returns it as built from
   * `input`, not as stored: createdBy and dayOfMonth come back undefined
   * and the timestamps are the device clock.
   */
  static async create(
    input: NewRecurringTransaction,
    createdBy: string,
  ): Promise<RecurringTransaction> {
    const ref = doc(recurring());
    const now = Timestamp.now();
    await setDoc(ref, {
      id: ref.id,
      groupId: input.groupId,
      type: input.type,
      amount: input.amount,
      description: input.description,
      category: input.category,
      frequency: input.frequency,
      nextDate: Timestamp.fromDate(input.startDate),
      isActive: true,
      createdBy,
      createdAt: now,
      updatedAt: now,
    });

    return toRecurring(
      {
        ...input,
        nextDate: {toDate: () => input.startDate},
        isActive: true,
        createdAt: {toDate: () => new Date()},
        updatedAt: {toDate: () => new Date()},
      },
      ref.id,
    );
  }

  /** Sets isActive and refreshes updatedAt. */
  static async setActive(id: string, isActive: boolean): Promise<void> {
    await updateDoc(doc(recurring(), id), {
      isActive,
      updatedAt: Timestamp.now(),
    });
  }

  static async delete(id: string): Promise<void> {
    await deleteDoc(doc(recurring(), id));
  }
}
