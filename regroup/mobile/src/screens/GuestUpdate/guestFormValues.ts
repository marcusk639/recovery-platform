import isEqual from 'lodash/isEqual';
import { Guest } from '../../entities/Guest';
import type { MoneyEdits } from '../../services/guest';
import {
  asCents,
  centsToDollars,
  formatCents,
  parseDollarsField,
} from '../../util/money';

/**
 * Money boundary for the guest update form.
 *
 * `guest.rentOwed` and `guest.choreFees` are stored in integer cents, but this
 * form is the one place a human edits them. It previously fed the raw stored
 * value into a text input (`mapPropsToValues: ({ guest }) => guest`) with no
 * conversion and no unit in the label, while every other screen rendered the
 * same fields as dollars. An operator typing `500` meaning $500 set the balance
 * to $5.00 — a silent 100x under-charge.
 *
 * Conversion lives here, in pure functions, so it is testable without rendering
 * the screen and so the formik config stays declarative.
 */

/** Money fields on Guest, stored in cents and edited in dollars. */
const CENTS_FIELDS = ['rentOwed', 'choreFees'] as const;

export type GuestFormValues = Record<string, unknown>;

/** Stored cents -> the dollar figures shown in the form. */
export function guestToFormValues(guest: Guest): GuestFormValues {
  const values: GuestFormValues = { ...guest };
  for (const field of CENTS_FIELDS) {
    values[field] = centsToDollars(asCents(storedCents(guest, field)));
  }
  return values;
}

function storedCents(guest: Guest, field: string): number {
  return (
    (guest as unknown as Record<string, number | undefined>)[field] ?? 0
  );
}

export type GuestMoneyUpdate =
  | {
      ok: true;
      payload: Partial<Guest>;
      authoritativeFields: ReadonlyArray<keyof Guest>;
      /** Each balance edit, from what the form showed to what was typed (#198). */
      moneyEdits: MoneyEdits;
    }
  | { ok: false; malformedFields: ReadonlyArray<keyof Guest> };

/**
 * Validates and converts the form's money fields in a single pass.
 *
 * One traversal, one parse per field, three outcomes sorted as we go. This was
 * three functions parsing the same field four times between them, where only
 * one of the four could reject — so the rejection travelled as "we returned
 * early" and money was protected by statement order at one call site.
 * Returning a discriminated result removes the ordering hazard rather than
 * enforcing it, and keeps authoritativeFields in the same arm as the payload
 * it describes so they cannot desynchronise.
 *
 * A field is judged only on what the operator TYPED. The form seeds each input
 * with centsToDollars(stored), so judging the seeded value would let a legacy
 * non-integer balance reject input nobody entered and brick every field on
 * that guest.
 */
export function guestMoneyUpdate(
  guest: Guest,
  values: GuestFormValues,
): GuestMoneyUpdate {
  const seeded = guestToFormValues(guest);
  // Only what the operator changed, plus the record's ids. updateGuest merges this over
  // the server's copy and the payload wins, so an untouched cached field would overwrite
  // a newer server value: the hourly charge moves rentDueDate on, and the rules refuse a
  // write below a manager that changes rentDueDate or customRent.
  const payload: Record<string, unknown> = { id: guest.id, houseId: guest.houseId };
  for (const [field, value] of Object.entries(values)) {
    if (!isEqual(value, seeded[field])) payload[field] = value;
  }
  const authoritativeFields: Array<keyof Guest> = [];
  const moneyEdits: MoneyEdits = {};
  const malformedFields: Array<keyof Guest> = [];

  for (const field of CENTS_FIELDS) {
    const raw = values[field] as string | number | undefined;
    const untouched = String(raw ?? '') === String(seeded[field] ?? '');
    const parsed = parseDollarsField(raw);

    if (!parsed.ok && parsed.reason === 'malformed' && !untouched) {
      malformedFields.push(field as keyof Guest);
      continue;
    }

    // Never in the payload: the edit carries the figure the form showed, and
    // the save is refused if a payment landed while the form was open (#198).
    delete payload[field];
    const stored = asCents(storedCents(guest, field));
    if (parsed.ok && parsed.cents !== stored) {
      moneyEdits[field] = { from: stored, to: parsed.cents };
    }
  }

  if (malformedFields.length > 0) {
    return { ok: false, malformedFields };
  }
  return {
    ok: true,
    payload: payload as Partial<Guest>,
    authoritativeFields,
    moneyEdits,
  };
}

/**
 * Owner decision OD-4 ("use rent first"): a combined rent + chore-fee payment
 * pays rentOwed first, so a resident can hold a rent credit (rentOwed < 0)
 * while their chore fees stay. Clearing or lowering the fees leaves that credit
 * in place; this is what staff are told before saving such an edit, or null.
 * The credit is the rent owed after this save (its own rentOwed edit, if any).
 */
export function choreFeeCreditWarning(guest: Guest, moneyEdits: MoneyEdits): string | null {
  const fees = moneyEdits.choreFees;
  if (!fees || fees.to >= fees.from) return null;
  const rentOwed = moneyEdits.rentOwed?.to ?? storedCents(guest, 'rentOwed');
  if (rentOwed >= 0) return null;
  return `This resident has a rent credit of ${formatCents(asCents(-rentOwed))} from a combined payment. Clearing the fees leaves that credit in place.`;
}
