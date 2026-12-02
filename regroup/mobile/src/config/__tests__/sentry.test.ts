/**
 * e2e builds must not report to the production Sentry project. Before this, an
 * e2e emulator build that crashed on purpose (E2EEmulatorUnreachable) was sent
 * to production Sentry tagged 'production'.
 *
 * Dev builds must not either (owner, 2026-12-02): they run against production
 * Firebase, so a developer's crash can carry real residents' data. Only store
 * and release builds (__DEV__ false, no e2e variant) report.
 */

const globals = global as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;

/** Loads the module as a build of that variant; `dev` is __DEV__ (Jest's own is true). */
const loadWithVariant = (variant?: string, dev = false) => {
  jest.resetModules();
  globals.__DEV__ = dev;
  if (variant === undefined) {
    delete process.env.E2E_VARIANT;
  } else {
    process.env.E2E_VARIANT = variant;
  }
  return require('../sentry') as typeof import('../sentry');
};

describe('sentryOptions', () => {
  const original = process.env.E2E_VARIANT;

  afterEach(() => {
    jest.resetModules();
    globals.__DEV__ = originalDev;
    if (original === undefined) {
      delete process.env.E2E_VARIANT;
    } else {
      process.env.E2E_VARIANT = original;
    }
  });

  it('is enabled for a store or release build, tagged production', () => {
    const options = loadWithVariant(undefined).sentryOptions();
    expect(options.enabled).toBe(true);
    expect(options.environment).toBe('production');
    expect(options.dsn).toMatch(/^https:\/\/.+@sentry\.io\//);
  });

  it('is disabled for a dev build, with no DSN for the native SDK either', () => {
    const options = loadWithVariant(undefined, true).sentryOptions();
    expect(options.enabled).toBe(false);
    expect(options.dsn).toBeUndefined();
    expect(options.environment).toBe('development');
  });

  // Loaded as release builds (__DEV__ false), so the e2e check is what turns them off.
  it.each(['emulator', 'staging'])('is disabled for the %s e2e build', (variant) => {
    const options = loadWithVariant(variant).sentryOptions();
    expect(options.enabled).toBe(false);
    expect(options.environment).toBe(`e2e-${variant}`);
    expect(options.dsn).toBeUndefined();
  });

  it('never sends PII, screenshots, the view hierarchy or session replays', () => {
    const options = loadWithVariant(undefined).sentryOptions() as Record<string, unknown>;
    expect(options.sendDefaultPii).toBe(false);
    expect(options.attachScreenshot).toBe(false);
    expect(options.attachViewHierarchy).toBe(false);
    expect(options.replaysSessionSampleRate).toBeUndefined();
    expect(options.replaysOnErrorSampleRate).toBeUndefined();
    expect(options.integrations).toBeUndefined();
  });

  it('treats an unrecognised variant as a store build', () => {
    const options = loadWithVariant('production').sentryOptions();
    expect(options.enabled).toBe(true);
    expect(options.environment).not.toMatch(/^e2e-/);
  });
});
