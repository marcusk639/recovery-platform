/**
 * A small in-memory Admin-SDK Firestore for tests that assert on resulting
 * documents rather than on mock calls: documents by path, dotted field
 * paths, merge, increment/serverTimestamp sentinels, create() that fails
 * with ALREADY_EXISTS (gRPC code 6), ==/in/array-contains queries, and
 * transactions that
 * run one at a time. Every document write is logged, so a test can replay
 * writes into a Firestore trigger the way Cloud Functions would. Snapshots
 * carry an updateTime, and update() honours a lastUpdateTime precondition
 * (FAILED_PRECONDITION, gRPC code 9). serverTimestamp() resolves to
 * SERVER_TIME unless the test passes its own clock.
 */
type Data = Record<string, any>;

export type WriteEvent = {
  path: string;
  before: Data | null;
  after: Data | null;
};

export const SERVER_TIME = "SERVER_TIME";

export const fieldValue = {
  increment: (n: number) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
};

/** Deep copy that keeps Timestamp-like values (anything with toDate). */
function clone<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (typeof (value as any).toDate === "function") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(clone) as T;
  }
  return Object.fromEntries(
    Object.entries(value as Data).map(([k, v]) => [k, clone(v)]),
  ) as T;
}

type Options = { serverTime?: () => unknown };

function resolve(current: unknown, value: any, options: Options): unknown {
  if (value && typeof value.__increment === "number") {
    return ((current as number) ?? 0) + value.__increment;
  }
  if (value && value.__serverTimestamp) {
    return options.serverTime ? options.serverTime() : SERVER_TIME;
  }
  return value;
}

function applyPatch(
  doc: Data,
  patch: Data,
  dotted: boolean,
  options: Options,
): Data {
  const next = clone(doc);
  Object.entries(patch).forEach(([field, value]) => {
    const keys = dotted ? field.split(".") : [field];
    const last = keys.pop() as string;
    const parent = keys.reduce((node, key) => {
      node[key] = node[key] ?? {};
      return node[key];
    }, next);
    parent[last] = resolve(parent[last], value, options);
  });
  return next;
}

export function createFirestoreFake(options: Options = {}) {
  const docs = new Map<string, Data>();
  const versions = new Map<string, number>();
  const writes: WriteEvent[] = [];
  let clock = 0;
  // A test may throw from here to simulate a crash before a write lands.
  let intercept: (path: string, after: Data | null) => void = () => {};

  const write = (path: string, after: Data | null) => {
    intercept(path, after);
    const before = docs.has(path) ? clone(docs.get(path)!) : null;
    if (after === null) {
      docs.delete(path);
    } else {
      docs.set(path, after);
    }
    versions.set(path, ++clock);
    writes.push({ path, before, after: clone(after) });
  };

  const snapshot = (path: string, ref: unknown) => {
    const data = docs.get(path);
    return {
      exists: data !== undefined,
      id: path.split("/").pop(),
      ref,
      updateTime: { version: versions.get(path) ?? 0 },
      data: () => clone(data),
    };
  };

  const patch = (base: Data, data: Data, dotted: boolean) =>
    applyPatch(base, data, dotted, options);

  const docRef = (path: string): any => {
    const ref: any = {
      id: path.split("/").pop(),
      path,
      collection: (name: string) => collectionRef(`${path}/${name}`),
      get: async () => snapshot(path, ref),
      create: async (data: Data) => {
        if (docs.has(path)) {
          throw Object.assign(new Error(`ALREADY_EXISTS: ${path}`), {
            code: 6,
          });
        }
        write(path, patch({}, data, false));
      },
      set: async (data: Data, options?: { merge?: boolean }) => {
        const base = options?.merge ? (docs.get(path) ?? {}) : {};
        write(path, patch(base, data, false));
      },
      update: async (
        data: Data,
        precondition?: { lastUpdateTime?: { version: number } },
      ) => {
        if (!docs.has(path)) {
          throw Object.assign(new Error(`NOT_FOUND: ${path}`), { code: 5 });
        }
        const expected = precondition?.lastUpdateTime?.version;
        if (expected !== undefined && expected !== versions.get(path)) {
          throw Object.assign(new Error(`FAILED_PRECONDITION: ${path}`), {
            code: 9,
          });
        }
        write(path, patch(docs.get(path)!, data, true));
      },
      delete: async () => write(path, null),
    };
    return ref;
  };

  type Filter = [string, string, any];
  const passes = (doc: Data, [field, op, value]: Filter) => {
    if (op === "in") {
      return value.includes(doc[field]);
    }
    if (op === "array-contains") {
      return Array.isArray(doc[field]) && doc[field].includes(value);
    }
    return doc[field] === value;
  };

  const query = (path: string, filters: Filter[]): any => ({
    where: (field: string, op: string, value: unknown) =>
      query(path, [...filters, [field, op, value]]),
    limit: () => query(path, filters),
    get: async () => {
      const matches = [...docs.keys()]
        .filter((p) => p.startsWith(`${path}/`))
        .filter((p) => !p.slice(path.length + 1).includes("/"))
        .filter((p) => filters.every((f) => passes(docs.get(p)!, f)))
        .map((p) => snapshot(p, docRef(p)));
      return {
        empty: matches.length === 0,
        size: matches.length,
        docs: matches,
      };
    },
  });

  const collectionRef = (path: string): any => ({
    ...query(path, []),
    doc: (id: string) => docRef(`${path}/${id}`),
    add: async (data: Data) => {
      const ref = docRef(`${path}/auto_${docs.size + writes.length}`);
      await ref.set(data);
      return ref;
    },
  });

  let queue: Promise<unknown> = Promise.resolve();
  const runTransaction = (fn: (tx: unknown) => Promise<unknown>) => {
    const run = async () => {
      const pending: (() => Promise<void>)[] = [];
      const tx = {
        get: (ref: any) => ref.get(),
        set: (ref: any, data: Data, options?: { merge?: boolean }) => {
          pending.push(() => ref.set(data, options));
          return tx;
        },
        update: (ref: any, patch: Data) => {
          pending.push(() => ref.update(patch));
          return tx;
        },
      };
      const result = await fn(tx);
      for (const apply of pending) {
        await apply();
      }
      return result;
    };
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const db = {
    collection: (name: string) => collectionRef(name),
    runTransaction,
  };

  return {
    db,
    writes,
    get: (path: string) => clone(docs.get(path)),
    seed: (path: string, data: Data) => {
      docs.set(path, clone(data));
      versions.set(path, ++clock);
    },
    paths: (prefix: string) =>
      [...docs.keys()].filter((p) => p.startsWith(prefix)),
    reset: () => {
      docs.clear();
      writes.length = 0;
      intercept = () => {};
    },
    interceptWrites: (fn: (path: string, after: Data | null) => void) => {
      intercept = fn;
    },
  };
}
