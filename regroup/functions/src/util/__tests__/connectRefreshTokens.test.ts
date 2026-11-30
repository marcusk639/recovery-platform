/**
 * util/connectRefreshTokens: the opaque, short-lived, single-use tokens that
 * stripeConnectReauth accepts in place of a raw Stripe account id (S12).
 *
 * A small in-memory Firestore stands in for the Admin SDK: doc(id).get/set,
 * and runTransaction with tx.get/tx.delete/tx.set.
 */
import { createHash } from "crypto";

jest.mock("firebase-admin/firestore", () => ({
  Timestamp: {
    fromMillis: (ms: number) => ({ toMillis: () => ms }),
  },
}));

import {
  CONNECT_REFRESH_TOKEN_COLLECTION,
  CONNECT_REFRESH_TOKEN_TTL_MS,
  consumeConnectRefreshToken,
  issueConnectRefreshToken,
} from "../connectRefreshTokens";

type Store = Map<string, Record<string, unknown>>;

function fakeDb(store: Store = new Map()) {
  const ref = (col: string, id: string) => ({ path: `${col}/${id}` });
  const db = {
    store,
    collection: (col: string) => ({
      doc: (id: string) => {
        const r = ref(col, id);
        return {
          ...r,
          set: async (data: Record<string, unknown>) => {
            store.set(r.path, data);
          },
        };
      },
    }),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        // A snapshot is immutable, as in Firestore: data read at get time.
        get: async (r: { path: string }) => {
          const data = store.get(r.path);
          return { exists: data !== undefined, data: () => data };
        },
        delete: (r: { path: string }) => {
          store.delete(r.path);
        },
      };
      return fn(tx);
    },
  };
  return db;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const NOW = 1_800_000_000_000;

describe("issueConnectRefreshToken", () => {
  it("returns a 43-char base64url token and stores only its hash", async () => {
    const db = fakeDb();
    const token = await issueConnectRefreshToken(
      { houseId: "house-1", stripeAccountId: "acct_1", issuedBy: "uid-1" },
      { db: db as never, now: NOW },
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const path = `${CONNECT_REFRESH_TOKEN_COLLECTION}/${sha(token)}`;
    expect(db.store.has(path)).toBe(true);
    // The raw token is never written anywhere.
    expect(JSON.stringify([...db.store.entries()])).not.toContain(token);
    const doc = db.store.get(path)!;
    expect(doc.houseId).toBe("house-1");
    expect(doc.stripeAccountId).toBe("acct_1");
    expect(doc.issuedBy).toBe("uid-1");
    expect((doc.expireAt as { toMillis(): number }).toMillis()).toBe(
      NOW + CONNECT_REFRESH_TOKEN_TTL_MS,
    );
  });

  it("issues a different token each time", async () => {
    const db = fakeDb();
    const input = { houseId: "h", stripeAccountId: "acct", issuedBy: "u" };
    const a = await issueConnectRefreshToken(input, { db: db as never, now: NOW });
    const b = await issueConnectRefreshToken(input, { db: db as never, now: NOW });
    expect(a).not.toBe(b);
  });

  it("keeps a given absolute expiry, so a refresh chain cannot outlive the first link", async () => {
    const db = fakeDb();
    const token = await issueConnectRefreshToken(
      { houseId: "h", stripeAccountId: "acct", issuedBy: "u", expiresAtMs: NOW + 5 },
      { db: db as never, now: NOW },
    );
    const doc = db.store.get(`${CONNECT_REFRESH_TOKEN_COLLECTION}/${sha(token)}`)!;
    expect((doc.expireAt as { toMillis(): number }).toMillis()).toBe(NOW + 5);
  });

  it("is valid for one hour", () => {
    expect(CONNECT_REFRESH_TOKEN_TTL_MS).toBe(60 * 60 * 1000);
  });
});

describe("consumeConnectRefreshToken", () => {
  async function issued(db: ReturnType<typeof fakeDb>) {
    return issueConnectRefreshToken(
      { houseId: "house-1", stripeAccountId: "acct_1", issuedBy: "uid-1" },
      { db: db as never, now: NOW },
    );
  }

  it("returns the grant for a fresh token", async () => {
    const db = fakeDb();
    const token = await issued(db);
    await expect(
      consumeConnectRefreshToken(token, { db: db as never, now: NOW + 1000 }),
    ).resolves.toEqual({
      houseId: "house-1",
      stripeAccountId: "acct_1",
      issuedBy: "uid-1",
      expiresAtMs: NOW + CONNECT_REFRESH_TOKEN_TTL_MS,
    });
  });

  it("is single-use: the second consume of the same token gets nothing", async () => {
    const db = fakeDb();
    const token = await issued(db);
    await consumeConnectRefreshToken(token, { db: db as never, now: NOW });
    await expect(
      consumeConnectRefreshToken(token, { db: db as never, now: NOW }),
    ).resolves.toBeNull();
    expect(db.store.size).toBe(0);
  });

  it("refuses an expired token and deletes it", async () => {
    const db = fakeDb();
    const token = await issued(db);
    await expect(
      consumeConnectRefreshToken(token, {
        db: db as never,
        now: NOW + CONNECT_REFRESH_TOKEN_TTL_MS,
      }),
    ).resolves.toBeNull();
    expect(db.store.size).toBe(0);
  });

  it("refuses an unknown token", async () => {
    const db = fakeDb();
    await issued(db);
    await expect(
      consumeConnectRefreshToken("A".repeat(43), { db: db as never, now: NOW }),
    ).resolves.toBeNull();
    expect(db.store.size).toBe(1);
  });

  it.each([
    ["empty", ""],
    ["a raw account id", "acct_1"],
    ["too long", "A".repeat(44)],
    ["a non-base64url character", `${"A".repeat(42)}=`],
  ])("refuses a malformed token (%s) without reading Firestore", async (_label, token) => {
    const db = fakeDb();
    const spy = jest.spyOn(db, "runTransaction");
    await expect(
      consumeConnectRefreshToken(token, { db: db as never, now: NOW }),
    ).resolves.toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses a stored grant with missing fields", async () => {
    const db = fakeDb();
    const token = "B".repeat(43);
    db.store.set(`${CONNECT_REFRESH_TOKEN_COLLECTION}/${sha(token)}`, {
      houseId: "house-1",
      expireAt: { toMillis: () => NOW + 1000 },
    });
    await expect(
      consumeConnectRefreshToken(token, { db: db as never, now: NOW }),
    ).resolves.toBeNull();
  });
});
