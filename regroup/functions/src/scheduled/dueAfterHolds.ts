/**
 * What is due per resident: the balance minus every amount still held for
 * them (in-flight attempts, unreconciled charges, reconciled payments whose
 * decrement hasn't committed).
 *
 * Read order (owner decision 2026-12-12): every hold is decided BEFORE the
 * balance it is subtracted from is read. The payment_intent.succeeded
 * webhook lowers rentOwed and sets payments/{id}.rentApplied in ONE
 * transaction, so relative to the two reads its commit lands:
 *   before the holds read  -> hold released, balance reduced: correct;
 *   between the two reads  -> hold counted, balance reduced: an undercharge, safe;
 *   after both             -> hold counted, balance unreduced: correct.
 * Reading the balance first (the old order) let a commit in between release
 * the hold against the unreduced balance: a second charge.
 *
 * Only residents whose holds were read (the earlier selection) are charged;
 * one newly selected by the fresh read waits for the next run.
 */
interface GuestDoc {
  id: string;
  data: () => Record<string, unknown> | undefined;
}

export function dueAfterHolds<D extends GuestDoc>(
  fresh: readonly D[],
  candidates: ReadonlySet<string>,
  holds: ReadonlyArray<ReadonlyMap<string, number>>,
): Array<{ doc: D; dueCents: number }> {
  return fresh
    .filter((doc) => candidates.has(doc.id))
    .map((doc) => {
      const rentOwed = (doc.data() ?? {}).rentOwed;
      const owed = typeof rentOwed === 'number' && Number.isFinite(rentOwed) ? rentOwed : 0;
      const held = holds.reduce((sum, byGuest) => sum + (byGuest.get(doc.id) ?? 0), 0);
      return { doc, dueCents: Math.round(owed - held) };
    })
    .filter((entry) => entry.dueCents > 0);
}
