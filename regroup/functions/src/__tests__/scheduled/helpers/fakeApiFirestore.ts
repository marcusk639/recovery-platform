/**
 * A chainable stand-in for a Firestore CollectionReference holding no
 * documents.
 *
 * Deliberately NOT a no-op. Suites that mock '../../api/firestore' and then
 * call runRentCollection() walk the real call path, so a stub that cannot
 * respond to count()/select() would make those suites pass while proving
 * nothing about whether the daily job reaches the collection at all.
 */
export function fakeEmptyCollection(): { where: jest.Mock } {
  const where: jest.Mock = jest.fn().mockReturnValue({
    // Self-chaining: reportPaymentsNeedingReconciliation chains two .where()
    // calls, so the first must return something that answers .where() again.
    get where() {
      return where;
    },
    count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }),
    select: () => ({ limit: () => ({ get: async () => ({ size: 0, docs: [] }) }) }),
    get: async () => ({ empty: true, size: 0, docs: [] }),
  });
  return { where };
}

/**
 * A stand-in for `houseCollection` in which every house can receive rent: an
 * active Stripe account named after the house id (`acct_<houseId>`).
 *
 * Autopay resolves each guest's destination from the house, so suites that are
 * not about routing still need houses that exist and are connected. Suites that
 * are about routing build their own.
 */
export function fakeActiveHouseCollection(): { doc: jest.Mock } {
  return {
    doc: jest.fn((id: string) => ({
      get: jest.fn(async () => ({
        exists: true,
        data: () => ({ stripeAccountId: `acct_${id}`, stripeStatus: 'active' }),
      })),
    })),
  };
}

/**
 * `paymentsCollection` with documents: the sweeps' where() chain finds none,
 * and doc(id).get() returns what `docs()` holds (by PaymentIntent id). An id
 * in `failing()` makes its read throw, to test the fail-safe path. Getters,
 * read at call time, because jest.mock factories run before the test file's
 * own variables are initialised.
 */
export function fakePaymentsCollection(
  docs: () => Map<string, Record<string, unknown>>,
  failing: () => Set<string> = () => new Set(),
): { where: jest.Mock; doc: jest.Mock } {
  return {
    ...fakeEmptyCollection(),
    doc: jest.fn((id: string) => ({
      get: jest.fn(async () => {
        if (failing().has(id)) throw new Error('firestore unavailable');
        const data = docs().get(id);
        return { exists: data !== undefined, get: (f: string) => data?.[f], data: () => data };
      }),
    })),
  };
}

type TxRef = { get(): Promise<unknown>; update(d: Record<string, unknown>): Promise<unknown> };
/**
 * `ratsFirestore` with a transaction runner over doc refs that have get and
 * update: writes apply as they are made, and a failed write fails the
 * transaction (residentPaymentHolds.ts closes records in one).
 */
export function fakeRatsFirestore() {
  return {
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const writes: Promise<unknown>[] = [];
      const result = await fn({
        get: (ref: TxRef) => ref.get(),
        update: (ref: TxRef, data: Record<string, unknown>) => writes.push(ref.update(data)),
      });
      await Promise.all(writes);
      return result;
    },
  };
}
