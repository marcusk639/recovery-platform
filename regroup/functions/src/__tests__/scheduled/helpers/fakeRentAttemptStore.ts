/**
 * In-memory stand-in for the `rent-collection-attempts` collection.
 *
 * Models the two things the in-flight guard depends on: `doc()` with no
 * arguments mints a fresh id (Firestore auto-id — never a sequential key), and
 * `where('status','in',[...])` sees every document earlier runs wrote.
 *
 * Shared by the rent-collection suites so neither has to carry it.
 */

/** Records Stripe-vs-Firestore call ordering across a run. */
export const callOrder: string[] = [];

export class FakeRentAttemptStore {
  docs = new Map<string, Record<string, unknown>>();
  failCreate = false;
  failUpdate = false;
  /** Ids handed out by doc(), in order, so tests can assert on shape. */
  mintedIds: string[] = [];
  private seq = 0;

  reset(): void {
    this.docs.clear();
    this.failCreate = false;
    this.failUpdate = false;
    this.mintedIds = [];
    this.seq = 0;
    callOrder.length = 0;
  }

  /** Seed an attempt as if an earlier run had written it. */
  seedAttempt(data: Record<string, unknown>): string {
    const id = `seeded-${this.docs.size}`;
    this.docs.set(id, { ...data });
    return id;
  }

  doc(id?: string) {
    const store = this;
    // Mimics Firestore: no argument means "mint an id for me".
    const docId = id ?? `auto-${(this.seq += 1)}-${Math.random().toString(36).slice(2, 8)}`;
    if (id === undefined) {
      this.mintedIds.push(docId);
    }

    return {
      id: docId,
      // For transactions (fakeApiFirestore.fakeRatsFirestore).
      get: async () => {
        const data = store.docs.get(docId);
        return { id: docId, exists: data !== undefined, data: () => (data ? { ...data } : undefined) };
      },
      create: async (data: Record<string, unknown>) => {
        callOrder.push('firestore:create');
        if (store.failCreate) {
          throw new Error('firestore unavailable');
        }
        store.docs.set(docId, { ...data });
      },
      update: async (data: Record<string, unknown>) => {
        callOrder.push('firestore:update');
        if (store.failUpdate) {
          throw new Error('firestore unavailable');
        }
        store.docs.set(docId, { ...(store.docs.get(docId) ?? {}), ...data });
      },
    };
  }

  where(field: string, op: string, value: unknown, earlier: Array<[string, string, unknown]> = []) {
    const store = this;
    const filters: Array<[string, string, unknown]> = [...earlier, [field, op, value]];
    const passes = (data: Record<string, unknown>, [f, o, v]: [string, string, unknown]) =>
      o === 'in'
        ? (v as unknown[]).includes(data[f])
        : o === '>='
          ? // String range, as on the ISO createdAt (chargedEscalation.ts).
            typeof data[f] === 'string' && (data[f] as string) >= (v as string)
          : data[f] === v;
    const matches = () =>
      [...store.docs.entries()].filter(([, data]) => filters.every((filter) => passes(data, filter)));

    // Mirrors the Firestore Query surface the production code actually uses:
    // .get(), .count().get(), and .select(...).limit(n).get().
    const snapshotOf = (
      entries: [string, Record<string, unknown>][],
      fields?: string[],
    ) => ({
      empty: entries.length === 0,
      size: entries.length,
      docs: entries.map(([id, data]) => ({
        id,
        // doc.ref is what the staleness branch needs in order to FLAG rather
        // than silently drop — the earlier double lacked it entirely.
        ref: store.doc(id),
        data: () =>
          fields
            ? Object.fromEntries(fields.filter((f) => f in data).map((f) => [f, data[f]]))
            : data,
      })),
    });

    const build = (fields?: string[], limit?: number) => ({
      // Chained filters (rent/inFlightCap.ts: guestId == and status in).
      where: (f: string, o: string, v: unknown) => store.where(f, o, v, filters),
      get: async () =>
        snapshotOf(limit === undefined ? matches() : matches().slice(0, limit), fields),
      select: (...f: string[]) => build(f, limit),
      limit: (n: number) => build(fields, n),
      count: () => ({
        // count() ignores select/limit in Firestore too — it is the full total.
        get: async () => ({ data: () => ({ count: matches().length }) }),
      }),
    });

    return build();
  }
}

/** A guest doc shaped the way scheduledRentCollection reads it. */
export const fakeGuestDoc = (id: string, rentOwed: number) => ({
  id,
  data: () => ({
    houseId: 'house-1',
    stripeCustomerId: `cus_${id}`,
    defaultPaymentMethodId: `pm_${id}`,
    autoPayEnabled: true,
    rentOwed,
  }),
});

/** A Stripe card decline — deterministic, no money moved. */
export const cardDecline = () => {
  const err = new Error('Your card was declined.') as Error & { type: string };
  err.type = 'StripeCardError';
  return err;
};
