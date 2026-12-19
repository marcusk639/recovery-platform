/**
 * Oxford officer seats (D27, owner decision OD-10, 2026-12-18).
 *
 * A seat is houses/{houseId}/officers/{role}, one doc per role, assigned by
 * the house's owners and managers. firestore.rules gives a seat holder the
 * house's books (comptroller, treasurer, president) only while the seat is
 * active, held by them, and before termEndsAt. Older builds wrote officers at
 * auto ids; those docs are not seats, the rules ignore them, and so does the app.
 */
import { collection, doc, setDoc, Timestamp, updateDoc } from '@react-native-firebase/firestore';
import { firestore } from '../../../firebase-setup';
import { Officer, OfficerRole } from '../../entities/oxford/Officer';
import { logException } from '../../util/logging';

export const OFFICER_ROLES: readonly OfficerRole[] = [
  'president',
  'treasurer',
  'secretary',
  'comptroller',
];

/** Fields the rules allow on a seat doc. Anything else is dropped before a write. */
export const SEAT_FIELDS = [
  'id',
  'role',
  'houseId',
  'isActive',
  'name',
  'userId',
  'guestId',
  'termStartDate',
  'termEndDate',
  'termEndsAt',
  'electedAt',
  'createdAt',
] as const;

export function isSeatId(id: string): id is OfficerRole {
  return (OFFICER_ROLES as readonly string[]).includes(id);
}

/** Only real seats: docs whose id is one of the four roles. */
export function seatsOnly<T extends { id: string }>(officers: T[]): T[] {
  return officers.filter((o) => isSeatId(o.id));
}

/**
 * When a term ends: local midnight at the start of the day after termEndDate
 * (YYYY-MM-DD), so the seat holds through the whole last day on this device.
 */
export function termEndsAtFor(termEndDate: string): Date {
  const [y, m, d] = termEndDate.split('-').map(Number);
  return new Date(y, m - 1, d + 1);
}

/** Milliseconds from a Firestore Timestamp, a Date, or a {seconds} shape. */
function millisOf(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  const v = value as { toMillis?: () => number; seconds?: number; _seconds?: number } | null;
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  const seconds = v?.seconds ?? v?._seconds;
  return typeof seconds === 'number' ? seconds * 1000 : null;
}

/**
 * Whether a seat given to an account no longer counts: its term has ended, or
 * it has no termEndsAt (the rules then grant nothing). A name-only seat (no
 * account) has no term to end.
 */
export function termEnded(
  officer: Pick<Officer, 'userId' | 'termEndsAt'>,
  now = Date.now(),
): boolean {
  if (!officer.userId) return false;
  const ends = millisOf(officer.termEndsAt);
  return ends === null || ends <= now;
}

// ─── Writers ─────────────────────────────────────────────────────────────────

function seatRef(houseId: string, role: OfficerRole) {
  return doc(collection(doc(collection(firestore, 'houses'), houseId), 'officers'), role);
}

/**
 * Assigns a seat: writes officers/{role} whole, as the rules allow it (owner or
 * manager; a resident with an account and an active guest doc in the house).
 * termEndsAt is derived from termEndDate. Replaces any previous holder.
 */
export async function createOfficer(officer: Omit<Officer, 'id'>): Promise<Officer> {
  const seat: Record<string, unknown> = { ...officer, id: officer.role };
  if (officer.termEndDate) {
    seat.termEndsAt = Timestamp.fromDate(termEndsAtFor(officer.termEndDate));
  }
  const data = Object.fromEntries(
    Object.entries(seat).filter(
      ([k, v]) => (SEAT_FIELDS as readonly string[]).includes(k) && v !== undefined,
    ),
  );
  try {
    await setDoc(seatRef(officer.houseId, officer.role), data);
    return data as unknown as Officer;
  } catch (error) {
    logException(error);
    throw new Error('Failed to create officer');
  }
}

/** Renews a seat's term (owners and managers): new dates and termEndsAt. */
export async function renewOfficerTerm(
  houseId: string,
  role: OfficerRole,
  termStartDate: string,
  termEndDate: string,
): Promise<void> {
  try {
    await updateDoc(seatRef(houseId, role), {
      termStartDate,
      termEndDate,
      termEndsAt: Timestamp.fromDate(termEndsAtFor(termEndDate)),
    });
  } catch (error) {
    logException(error);
    throw new Error('Failed to renew officer term');
  }
}
