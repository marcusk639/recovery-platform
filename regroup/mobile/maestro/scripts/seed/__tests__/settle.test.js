/**
 * The seed waits for what the emulator's triggers write instead of sleeping a
 * fixed time, so these waits must neither return early nor hang.
 */
const { waitUntil, waitForQuiet } = require('../settle');

const fast = { intervalMs: 5 };

describe('waitUntil', () => {
  it('returns once the check passes', async () => {
    let calls = 0;
    await waitUntil(async () => ++calls >= 3, 'three calls', fast);
    expect(calls).toBe(3);
  });

  it('names what it waited for when it times out', async () => {
    await expect(
      waitUntil(async () => false, 'the dispute mirror', { ...fast, timeoutMs: 30 }),
    ).rejects.toThrow(/the dispute mirror/);
  });
});

describe('waitForQuiet', () => {
  it('waits until the fingerprint stops changing for the quiet period', async () => {
    const values = ['a', 'b', 'c', 'c', 'c', 'c', 'c', 'c', 'c', 'c', 'c', 'c'];
    let reads = 0;
    await waitForQuiet(async () => values[Math.min(reads++, values.length - 1)], {
      ...fast,
      quietMs: 25,
    });
    // It saw the last change ('c') and then stayed for the quiet period.
    expect(reads).toBeGreaterThanOrEqual(4);
  });

  it('starts the quiet period again after every change', async () => {
    const start = Date.now();
    let reads = 0;
    // Changes on each of the first 8 reads, then holds.
    await waitForQuiet(async () => String(Math.min(reads++, 8)), { ...fast, quietMs: 20 });
    expect(reads).toBeGreaterThan(8);
    expect(Date.now() - start).toBeGreaterThanOrEqual(20);
  });

  it('times out when the fingerprint never settles', async () => {
    let reads = 0;
    await expect(
      waitForQuiet(async () => String(reads++), { ...fast, quietMs: 20, timeoutMs: 60 }),
    ).rejects.toThrow(/quiet/);
  });
});
