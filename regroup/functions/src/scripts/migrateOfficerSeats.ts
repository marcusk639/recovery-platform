/**
 * D27 (owner decisions 2026-12-18): Oxford officer seats become role-keyed,
 * `houses/{houseId}/officers/{role}`. The old OfficerManagement wrote holders
 * at auto ids, which the new rules and app ignore. This one-off copies each
 * Oxford house's active auto-id holder per role to its seat, then deactivates
 * the old doc (kept for history).
 *
 * Dry run is the DEFAULT — writing requires --apply. Never run it against a
 * live project without the owner's approval.
 *
 *   npm run migrate:officer-seats:dry-run
 *   npm run migrate:officer-seats:apply
 *   REGROUP_SCRIPT_TARGET=regroup-e2e npm run migrate:officer-seats:dry-run
 *
 * The target is scriptBootstrap's: PRODUCTION phoenix-cleanhouse unless
 * FIRESTORE_EMULATOR_HOST or REGROUP_SCRIPT_TARGET=regroup-e2e is set.
 *
 * Per Oxford house (houseType 'oxford' or oxfordEnabled) and role
 * (president, treasurer, secretary, comptroller):
 * - The holder is the active doc at an auto id (any id that isn't a role)
 *   with that role. Several: the latest electedAt (else createdAt) is kept and
 *   the others deactivated, reported.
 * - A seat whose doc already has a userId is never overwritten; old active
 *   holders of that role are deactivated.
 * - Otherwise the seat is written with role, houseId, isActive, name (the
 *   holder's, else the seat's onboarding name), userId, guestId,
 *   termStartDate, termEndDate, termEndsAt, electedAt, createdAt, id = role.
 *   - guestId: only when exactly one guest has houseId == the house, userId ==
 *     the holder's and status 'active'.
 *   - termEndsAt: a Timestamp at 00:00 UTC of the day after termEndDate
 *     (`YYYY-MM-DD`), so the seat lasts through its last day.
 *   - No userId, no single active guest, or a missing or bad termEndDate:
 *     skipped and reported; nothing is written for that role, and the old doc
 *     keeps its id, role and isActive.
 * - Each seat is written in one batch with its deactivations. Re-running is
 *   safe: a copied seat has a userId and its old holders are inactive.
 * A house that fails is logged by id and skipped; the run lists the failed
 * ids and exits 1. Logs house, role and officer ids and counts, never names.
 */
import './scriptBootstrap';
import * as admin from 'firebase-admin';

const ROLES = ['president', 'treasurer', 'secretary', 'comptroller'] as const;
type Role = (typeof ROLES)[number];
type Doc = Record<string, unknown>;

export type SkipReason = 'no_user' | 'no_active_guest' | 'several_active_guests' | 'bad_term_end';

export interface Counts {
  /** Oxford houses scanned. */
  houses: number;
  /** Seats copied (or, in a dry run, that would be). */
  copied: number;
  /** Seats that already had a userId and were left as they are. */
  alreadyAssigned: number;
  /** Old auto-id docs set (or to be set) inactive. */
  deactivated: number;
  skipped: Array<{ houseId: string; role: Role; officerId: string; reason: SkipReason }>;
  multiple: Array<{ houseId: string; role: Role; kept: string; deactivated: string[] }>;
  /** Ids of houses that failed (logged, skipped). */
  failed: string[];
}

const isRole = (id: string): id is Role => (ROLES as readonly string[]).includes(id);

/** electedAt or createdAt as epoch ms: an ISO string, a Timestamp or a Date; else 0. */
function when(value: unknown): number {
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (value instanceof Date) return value.getTime();
  const toMillis = (value as { toMillis?: unknown } | null)?.toMillis;
  return typeof toMillis === 'function' ? (toMillis.call(value) as number) : 0;
}

/** 00:00 UTC of the day after a `YYYY-MM-DD` termEndDate, or null when it isn't a real day. */
export function termEndsAtMillis(termEndDate: unknown): number | null {
  const m = typeof termEndDate === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(termEndDate) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d)
    return null;
  return Date.UTC(y, mo - 1, d + 1);
}

/** The one active guest of the house with this userId, or why there isn't one. */
async function guestFor(
  database: FirebaseFirestore.Firestore,
  houseId: string,
  userId: string,
): Promise<{ guestId: string } | { reason: SkipReason }> {
  const snap = await database
    .collection('guests')
    .where('houseId', '==', houseId)
    .where('userId', '==', userId)
    .where('status', '==', 'active')
    .get();
  if (snap.docs.length === 0) return { reason: 'no_active_guest' };
  if (snap.docs.length > 1) return { reason: 'several_active_guests' };
  return { guestId: snap.docs[0].id };
}

type OfficerDoc = { id: string; ref: FirebaseFirestore.DocumentReference; data: Doc };

/** The role-keyed seat doc for a holder, or why it can't be written. */
async function seatFor(
  database: FirebaseFirestore.Firestore,
  houseId: string,
  role: Role,
  holder: OfficerDoc,
  seat: Doc | undefined,
): Promise<{ doc: Doc } | { reason: SkipReason }> {
  const { data } = holder;
  if (typeof data.userId !== 'string' || data.userId === '') return { reason: 'no_user' };
  const ends = termEndsAtMillis(data.termEndDate);
  if (ends === null) return { reason: 'bad_term_end' };
  const guest = await guestFor(database, houseId, data.userId);
  if ('reason' in guest) return guest;
  const name = typeof data.name === 'string' && data.name !== '' ? data.name : seat?.name;
  return {
    doc: {
      id: role,
      role,
      houseId,
      isActive: data.isActive === true,
      ...(typeof name === 'string' ? { name } : {}),
      userId: data.userId,
      guestId: guest.guestId,
      ...(data.termStartDate != null ? { termStartDate: data.termStartDate } : {}),
      termEndDate: data.termEndDate,
      termEndsAt: admin.firestore.Timestamp.fromMillis(ends),
      ...(data.electedAt != null ? { electedAt: data.electedAt } : {}),
      ...(data.createdAt != null ? { createdAt: data.createdAt } : {}),
    },
  };
}

/** One role of one house: decides, logs, and (with apply) writes in one batch. */
async function migrateRole(
  database: FirebaseFirestore.Firestore,
  houseId: string,
  role: Role,
  officers: OfficerDoc[],
  apply: boolean,
  counts: Counts,
): Promise<void> {
  const holders = officers
    .filter((o) => !isRole(o.id) && o.data.role === role && o.data.isActive === true)
    .sort(
      (a, b) =>
        when(b.data.electedAt ?? b.data.createdAt) - when(a.data.electedAt ?? a.data.createdAt),
    );
  if (holders.length === 0) return;
  const seat = officers.find((o) => o.id === role)?.data;
  const [kept, ...others] = holders;
  const verb = apply ? '' : 'would ';

  let toDeactivate: OfficerDoc[];
  let write: Doc | null = null;
  if (typeof seat?.userId === 'string' && seat.userId !== '') {
    counts.alreadyAssigned += 1;
    toDeactivate = holders;
    console.log(
      `  ${houseId} ${role}: seat already assigned; ${verb}deactivate ${holders
        .map((h) => h.id)
        .join(', ')}`,
    );
  } else {
    const decided = await seatFor(database, houseId, role, kept, seat);
    if (others.length) {
      counts.multiple.push({ houseId, role, kept: kept.id, deactivated: others.map((o) => o.id) });
      console.log(`  ${houseId} ${role}: ${holders.length} active holders, latest ${kept.id}`);
    }
    if ('reason' in decided) {
      counts.skipped.push({ houseId, role, officerId: kept.id, reason: decided.reason });
      console.log(`  ${houseId} ${role}: skipped ${kept.id} (${decided.reason})`);
      return;
    }
    write = decided.doc;
    toDeactivate = holders;
    console.log(
      `  ${houseId} ${role}: ${verb}copy ${kept.id} to ${role}; ${verb}deactivate ${holders
        .map((h) => h.id)
        .join(', ')}`,
    );
  }

  if (apply) {
    const batch = database.batch();
    if (write)
      batch.set(database.collection('houses').doc(houseId).collection('officers').doc(role), write);
    toDeactivate.forEach((h) => batch.update(h.ref, { isActive: false }));
    await batch.commit();
  }
  if (write) counts.copied += 1;
  counts.deactivated += toDeactivate.length;
}

export async function run(database: FirebaseFirestore.Firestore, apply: boolean): Promise<Counts> {
  console.log(`Mode: ${apply ? 'LIVE (writes)' : 'DRY RUN (no writes)'} — officer seats`);
  const counts: Counts = {
    houses: 0,
    copied: 0,
    alreadyAssigned: 0,
    deactivated: 0,
    skipped: [],
    multiple: [],
    failed: [],
  };
  const houses = await database.collection('houses').get();
  for (const house of houses.docs) {
    const data = house.data() ?? {};
    if (data.houseType !== 'oxford' && data.oxfordEnabled !== true) continue;
    counts.houses += 1;
    try {
      const snap = await database.collection('houses').doc(house.id).collection('officers').get();
      const officers = snap.docs.map((d) => ({ id: d.id, ref: d.ref, data: d.data() ?? {} }));
      for (const role of ROLES)
        await migrateRole(database, house.id, role, officers, apply, counts);
    } catch (err) {
      counts.failed.push(house.id);
      console.error(`  ${house.id}: failed`, (err as Error)?.message);
    }
  }

  console.log('\n--- Summary ---');
  console.log(`Oxford houses:     ${counts.houses}`);
  console.log(`${apply ? 'Copied:           ' : 'Would copy:       '} ${counts.copied}`);
  console.log(`${apply ? 'Deactivated:      ' : 'Would deactivate: '} ${counts.deactivated}`);
  console.log(`Already assigned:  ${counts.alreadyAssigned}`);
  console.log(`Skipped:           ${counts.skipped.length}`);
  console.log(`Several holders:   ${counts.multiple.length}`);
  if (counts.failed.length) console.log(`\nFailed: ${counts.failed.join(', ')} (re-run for these)`);
  if (!apply) console.log('\nNothing was written. Re-run with --apply to commit.');
  return counts;
}

/** 1 when any house failed, so a wrapper or CI sees an incomplete run. */
export function exitCode(counts: Counts): number {
  return counts.failed.length > 0 ? 1 : 0;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<Counts> {
  return run(admin.firestore(), argv.includes('--apply'));
}

if (require.main === module) {
  main().then(
    (counts) => process.exit(exitCode(counts)),
    (err) => {
      console.error('migrateOfficerSeats failed:', (err as Error)?.message);
      process.exit(1);
    },
  );
}
