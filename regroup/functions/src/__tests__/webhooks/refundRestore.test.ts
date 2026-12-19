// A refunded rent payment puts the refunded amount back on the balance, once
// per refunded cent (#198; owner decision 2026-11-09).
jest.mock("firebase-admin", () => ({
  firestore: {
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      delete: () => ({ __delete: true }),
    },
  },
}));
jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), warn: jest.fn() },
}));

import {
  rentAppliedFields,
  rentDecrementCents,
  restoreRefundedRent,
} from "../../webhooks/refundRestore";
import { restoreDisputedRent } from "../../webhooks/disputeRentRestore";

type Doc = Record<string, any>;

// Just enough Firestore for one transaction: get, update and set (merge).
function fakeDb(docs: Record<string, Doc>) {
  const ref = (path: string) => ({ path });
  const apply = (path: string, data: Doc) => {
    const target = (docs[path] = docs[path] ?? {});
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object" && "__delete" in value) delete target[key];
      else
        target[key] =
          value && typeof value === "object" && "__increment" in value
            ? (target[key] ?? 0) + value.__increment
            : value;
    }
  };
  return {
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
    runTransaction: async (fn: (txn: any) => Promise<any>) =>
      fn({
        get: async ({ path }: { path: string }) => ({
          exists: path in docs,
          get: (field: string) => docs[path]?.[field],
        }),
        update: ({ path }: { path: string }, data: Doc) => apply(path, data),
        set: ({ path }: { path: string }, data: Doc) => apply(path, data),
      }),
  } as any;
}

const rentPayment = (extra: Doc = {}): Record<string, Doc> => ({
  "payments/pi_1": {
    guestId: "g1",
    amount: 15000,
    rentApplied: true,
    rentAppliedAmountCents: 15000,
    ...extra,
  },
  "guests/g1": { rentOwed: 0 },
});

describe("restoreRefundedRent (#198)", () => {
  it("skips a late payload from a full second before a failed refund was reconciled", async () => {
    // refundFailureRent.ts read Stripe at 2000.5 s; this charge.refunded is from
    // second 1999 and its amount_refunded may still count the refund that failed.
    const docs = rentPayment({ refundRestoredCents: 0, refundRestoreAsOfMs: 2000500 });
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000, 1999)).toBe(0);
    expect(docs["guests/g1"].rentOwed).toBe(0);
    // Second 2000 may be after the read (whole seconds): applied, and stamped
    // so a reconcile that read before the next second reads again.
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000, 2000)).toBe(15000);
    expect(docs["payments/pi_1"].refundRestoreEventMs).toBe(2001000);
  });

  it("puts a full refund back on the balance", async () => {
    const docs = rentPayment();
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000)).toBe(15000);
    expect(docs["guests/g1"].rentOwed).toBe(15000);
    expect(docs["payments/pi_1"].refundRestoredCents).toBe(15000);
  });

  it("restores once when the same refund event arrives twice", async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    await restoreRefundedRent(db, "pi_1", 15000);
    expect(await restoreRefundedRent(db, "pi_1", 15000)).toBe(0);
    expect(docs["guests/g1"].rentOwed).toBe(15000);
  });

  it("restores a partial refund, then only the rest of a later one", async () => {
    const docs = rentPayment();
    const db = fakeDb(docs);
    expect(await restoreRefundedRent(db, "pi_1", 5000)).toBe(5000);
    expect(await restoreRefundedRent(db, "pi_1", 15000)).toBe(10000);
    expect(docs["guests/g1"].rentOwed).toBe(15000);
  });

  it("never restores more than the payment took off the balance", async () => {
    const docs = rentPayment({ rentAppliedAmountCents: 10000 });
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000)).toBe(10000);
    expect(docs["guests/g1"].rentOwed).toBe(10000);
  });

  it("leaves the balance alone for a payment that never lowered rent", async () => {
    const docs = rentPayment({ rentApplied: undefined });
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000)).toBe(0);
    expect(docs["guests/g1"].rentOwed).toBe(0);
  });

  it("does nothing, without throwing, when the payment doc doesn't exist yet", async () => {
    const docs: Record<string, Doc> = { "guests/g1": { rentOwed: 0 } };
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000)).toBe(0);
    expect(docs["guests/g1"].rentOwed).toBe(0);
  });
});

describe("restoreRefundedRent when the resident's record is gone (review)", () => {
  it("skips it without throwing, so the event can finish", async () => {
    const docs = rentPayment();
    delete docs["guests/g1"];
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000)).toBe(0);
    expect(docs["guests/g1"]).toBeUndefined();
  });
});

describe("restoreRefundedRent for a refunded subscription invoice (go-live C7c)", () => {
  // payment_intent.succeeded writes a partial doc for an intent with no rent
  // metadata, such as a legacy subscription invoice's, and never sets
  // rentApplied on it. The guestId here is so the rentApplied guard, not a
  // missing guest, is what leaves the balance alone.
  it("changes no balance and no doc when the payment never lowered rent", async () => {
    const docs: Record<string, Doc> = {
      "payments/pi_invoice": {
        stripePaymentIntentId: "pi_invoice",
        amount: 1100,
        status: "succeeded",
        houseId: null,
        guestId: "g1",
      },
      "guests/g1": { rentOwed: 5000 },
    };
    const before = JSON.parse(JSON.stringify(docs));
    expect(await restoreRefundedRent(fakeDb(docs), "pi_invoice", 1100)).toBe(0);
    expect(docs["guests/g1"].rentOwed).toBe(5000);
    expect(docs).toEqual(before);
  });
});

describe("rentDecrementCents: a refund handled before the payment (review)", () => {
  it("takes the whole payment off when nothing was refunded", () => {
    expect(rentDecrementCents(15000, undefined)).toEqual({ decrement: 15000, alreadyRestored: 0 });
  });

  it("takes off only what wasn't already refunded", () => {
    expect(rentDecrementCents(15000, 5000)).toEqual({ decrement: 10000, alreadyRestored: 5000 });
  });

  it("takes nothing off a payment refunded in full", () => {
    expect(rentDecrementCents(15000, 20000)).toEqual({ decrement: 0, alreadyRestored: 15000 });
  });

  it("ignores a refund figure that isn't a number", () => {
    expect(rentDecrementCents(15000, "x")).toEqual({ decrement: 15000, alreadyRestored: 0 });
  });
});

// XL-3: a client could create payments/{pi} before paying with server-only
// restore fields pre-set; payment_intent.succeeded writes or clears them.
describe("rentAppliedFields: restore fields a client pre-set", () => {
  const NOW = 5_000_000;
  const hostile = {
    guestId: "g1",
    amount: 15000,
    status: "pending",
    refundRestoredCents: 9_999_999,
    disputeRestoredCents: 9_999_999,
    disputeRestores: { dp_1: 0 },
    refundRestoreEventMs: 9_999_999_999,
    refundRestoreAsOfMs: 9_999_999_999,
  };
  // The succeeded transaction's write, as a merge onto the pre-set record.
  const applySucceeded = async (docs: Record<string, Doc>) => {
    const payment = docs["payments/pi_1"];
    const { alreadyRestored } = rentDecrementCents(15000, payment.refundedAmountCents);
    await fakeDb(docs).runTransaction(async (txn: any) =>
      txn.set(
        { path: "payments/pi_1" },
        rentAppliedFields(15000, alreadyRestored, payment.refundRestoreAsOfMs, NOW),
      ),
    );
  };

  it("lets a later refund put the rent back", async () => {
    const docs = { "payments/pi_1": { ...hostile }, "guests/g1": { rentOwed: 0 } };
    await applySucceeded(docs);
    expect(docs["payments/pi_1"]).toMatchObject({
      rentApplied: true,
      refundRestoredCents: 0,
      disputeRestoredCents: 0,
    });
    expect(await restoreRefundedRent(fakeDb(docs), "pi_1", 15000, NOW / 1000 + 10)).toBe(15000);
    expect(docs["guests/g1"].rentOwed).toBe(15000);
  });

  it("lets a lost dispute put the rent back, even under a pre-set dispute id", async () => {
    const docs = { "payments/pi_1": { ...hostile }, "guests/g1": { rentOwed: 0 } };
    await applySucceeded(docs);
    expect(docs["payments/pi_1"].disputeRestores).toBeUndefined();
    expect(await restoreDisputedRent(fakeDb(docs), "pi_1", "dp_1", 15000)).toBe(15000);
    expect(docs["guests/g1"].rentOwed).toBe(15000);
  });

  it("clears the restore and reconcile times, which no client may set", () => {
    const fields = rentAppliedFields(15000, 0, 9_999_999_999, NOW);
    expect(fields.refundRestoreEventMs).toEqual({ __delete: true });
    expect(fields.refundRestoreAsOfMs).toEqual({ __delete: true });
    expect(rentAppliedFields(15000, 0, "x", NOW).refundRestoreAsOfMs).toEqual({ __delete: true });
  });

  it("keeps what a refund or failed refund handled first recorded", () => {
    // charge.refunded landed first (#198): netted out, recorded as restored.
    const fields = rentAppliedFields(15000, 5000, NOW - 1000, NOW);
    expect(fields.refundRestoredCents).toBe(5000);
    // A failed refund reconciled first read Stripe in the past: kept.
    expect("refundRestoreAsOfMs" in fields).toBe(false);
  });
});
