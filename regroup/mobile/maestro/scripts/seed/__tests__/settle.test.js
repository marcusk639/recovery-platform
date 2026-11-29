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
    let reads = 0;
    let lastChangeAt = 0;
    // Changes on each of the first 8 reads, then holds.
    await waitForQuiet(
      async () => {
        const value = Math.min(reads++, 8);
        if (value === reads - 1) lastChangeAt = Date.now();
        return String(value);
      },
      { ...fast, quietMs: 20 },
    );
    // Timed from the last change, not from the start or the first repeat.
    expect(Date.now() - lastChangeAt).toBeGreaterThanOrEqual(20);
  });

  it('rethrows an error from read() instead of polling on', async () => {
    await expect(
      waitForQuiet(
        async () => {
          throw new Error('permission denied');
        },
        { ...fast, quietMs: 20 },
      ),
    ).rejects.toThrow('permission denied');
  });

  it('times out when the fingerprint never settles', async () => {
    let reads = 0;
    await expect(
      waitForQuiet(async () => String(reads++), { ...fast, quietMs: 20, timeoutMs: 60 }),
    ).rejects.toThrow(/quiet/);
  });
});
