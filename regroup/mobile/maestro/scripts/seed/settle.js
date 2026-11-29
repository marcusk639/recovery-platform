/**
 * Waits on what the emulator's Firestore triggers write, instead of fixed
 * sleeps. A trigger runs a while after the write that fires it (about a second
 * on a laptop, longer on a busy CI runner), and the emulator exposes no "idle"
 * signal: draining its queue through the hub drops events Firestore has not
 * delivered yet, and re-enabling triggers reloads every function (3-4 s).
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(check, what, { timeoutMs = 30000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return;
    if (Date.now() >= deadline) {
      throw new Error(`Timed out after ${timeoutMs} ms waiting for ${what}`);
    }
    await sleep(intervalMs);
  }
}

/**
 * Resolves once `read()` returns the same value for `quietMs`. Pass a
 * fingerprint of the data the triggers write, such as docTimes(db).
 */
async function waitForQuiet(read, { quietMs, timeoutMs = 30000, intervalMs = 100 }) {
  const deadline = Date.now() + timeoutMs;
  let last = await read();
  let since = Date.now();
  for (;;) {
    await sleep(intervalMs);
    const now = await read();
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Firestore was not quiet for ${quietMs} ms within ${timeoutMs} ms`);
    }
  }
}

/**
 * Every top-level document's path and update time: any trigger write to a
 * top-level collection changes it. Subcollection writes and Auth claim changes
 * do not; every trigger write on the seed's path is top-level today.
 */
async function docTimes(db) {
  const collections = await db.listCollections();
  const lists = await Promise.all(
    collections.map(async (c) =>
      (await c.select().get()).docs.map(
        (d) => `${d.ref.path}@${d.updateTime.seconds}.${d.updateTime.nanoseconds}`,
      ),
    ),
  );
  return lists.flat().sort().join('\n');
}

module.exports = { waitUntil, waitForQuiet, docTimes };
