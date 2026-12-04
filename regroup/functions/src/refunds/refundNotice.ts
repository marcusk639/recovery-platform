/**
 * The push the house's owners get when a manager refunds rent from the app
 * (design §3, "Refund"). An owner's own refund tells nobody. The text names
 * the staff member who refunded, never the resident: it reaches a lock screen.
 */
import * as admin from 'firebase-admin';
import { houseOwnerRecipients } from '../util/staffRecipients';

const DEFAULT_TIME_ZONE = 'America/New_York';

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** "Nov 3", in the house's time zone; an unknown zone falls back to Eastern. */
export function paymentDay(date: Date, timeZone: unknown): string {
  const format = (zone: string) =>
    date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });
  try {
    return format(typeof timeZone === 'string' && timeZone ? timeZone : DEFAULT_TIME_ZONE);
  } catch {
    return format(DEFAULT_TIME_ZONE);
  }
}

export interface RefundNoticeInput {
  staffName: string;
  amountCents: number;
  houseCostCents: number;
  /** The payment's day, or null when the record has no date. */
  paidOn: string | null;
  /** Whether the charge records Regroup's margin (houseShare.ts); older charges don't. */
  marginRecorded: boolean;
}

export function refundNoticeFor(input: RefundNoticeInput): { title: string; body: string } {
  const payment = input.paidOn ? `the ${input.paidOn} payment` : 'a rent payment';
  const why = input.marginRecorded
    ? "the refund, less Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return."
    : 'the refund, less the fee on it.';
  return {
    title: 'Rent refunded',
    body:
      `${input.staffName} refunded ${dollars(input.amountCents)} of ${payment}. ` +
      `${dollars(input.houseCostCents)} comes out of your balance: ${why}`,
  };
}

/** The staff member's name from their user doc, or a neutral stand-in. */
export async function staffNameOf(uid: string): Promise<string> {
  const user = await admin.firestore().collection('users').doc(uid).get();
  const first = user.exists ? user.get('firstName') : undefined;
  const last = user.exists ? user.get('lastName') : undefined;
  const name = [first, last]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .map((part) => part.trim())
    .join(' ');
  return name || 'A manager';
}

/**
 * Whether the caller refunds as an owner (by record, `superAdminId` or
 * `ownerId`) or as a manager, and which owners to tell: none for an owner's
 * own refund, else every owner.
 */
export async function ownersToTell(
  houseId: string,
  house: { superAdminId?: unknown; ownerId?: unknown },
  callerUid: string,
): Promise<{ callerTier: 'owner' | 'manager'; tell: string[] }> {
  const owners = await houseOwnerRecipients(houseId, house);
  if (owners.includes(callerUid) || house.ownerId === callerUid) {
    return { callerTier: 'owner', tell: [] };
  }
  return { callerTier: 'manager', tell: owners };
}
