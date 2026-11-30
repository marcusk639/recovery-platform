// The welcome email a new operator gets once their first checkout succeeds
// (util/operatorWelcomeEmail.ts). The builder, the first-plan rule, and the
// sender's promise never to fail or hang the checkout.
import * as fs from 'fs';
import * as path from 'path';

const mockSendEmail = jest.fn();
jest.mock('../../util/email', () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
  regroupEmail: 'admin@regroup-app.com',
}));
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('firebase-functions', () => ({ logger: mockLogger }));

import {
  APP_STORE_URL,
  PLAY_STORE_URL,
  buildOperatorWelcomeEmail,
  isFirstOperatorPlan,
  welcomeNewOperator,
} from '../../util/operatorWelcomeEmail';

// 2026-12-06T18:00:00Z: Dec 6 in every US mainland zone.
const TRIAL_END = Date.UTC(2026, 11, 6, 18, 0, 0);

const checkout = (overrides: Record<string, unknown> = {}) => ({
  uid: 'user-1',
  auth: { token: { email: 'op@test.com' } } as { token?: { email?: unknown } } | undefined,
  before: { subscriptionMetadata: { status: '', subscriptionId: '', houses: {} } },
  planLabel: 'Traditional Starter',
  billingInterval: 'month' as const,
  status: 'trialing',
  currentPeriodEnd: TRIAL_END,
  ...overrides,
});
const logged = () =>
  JSON.stringify([
    mockLogger.info.mock.calls,
    mockLogger.warn.mock.calls,
    mockLogger.error.mock.calls,
  ]);

beforeEach(() => {
  jest.clearAllMocks();
  mockSendEmail.mockResolvedValue(true);
});

describe('buildOperatorWelcomeEmail', () => {
  const build = (o: Partial<Parameters<typeof buildOperatorWelcomeEmail>[0]> = {}) =>
    buildOperatorWelcomeEmail({
      planLabel: 'Traditional Starter',
      billingInterval: 'month',
      trialEndsAt: TRIAL_END,
      signInEmail: 'op@test.com',
      ...o,
    });

  it('names the plan, the trial end, both stores and the sign-in email in both bodies', () => {
    const email = build();
    expect(email.subject).toBe('Welcome to Regroup');
    for (const body of [email.text, email.html]) {
      expect(body).toContain('Traditional Starter');
      expect(body).toContain('billed monthly');
      expect(body).toContain('December 6, 2026');
      expect(body).toContain(APP_STORE_URL);
      expect(body).toContain(PLAY_STORE_URL.replace(/&/g, body === email.html ? '&amp;' : '&'));
      expect(body).toContain('op@test.com');
      expect(body).toMatch(/sign in with this email/i);
    }
  });

  it('says yearly for an annual plan', () => {
    expect(build({ billingInterval: 'year' }).text).toContain('billed yearly');
  });

  it('dates the trial end on the US west coast, never a day later than the operator sees', () => {
    // 03:00 UTC on Dec 7 is still Dec 6 in Los Angeles (and in Chicago, New York).
    const email = build({ trialEndsAt: Date.UTC(2026, 11, 7, 3, 0, 0) });
    expect(email.text).toContain('December 6, 2026');
  });

  it('leaves out the trial line when there is no trial end', () => {
    const email = build({ trialEndsAt: null });
    expect(email.text).not.toMatch(/trial/i);
    expect(email.html).not.toMatch(/trial/i);
  });

  it('escapes the plan label and the email address in the html body only', () => {
    const email = build({ planLabel: '<b>Plan</b> & "Co"', signInEmail: "o'p<x>@test.com" });
    expect(email.html).toContain('&lt;b&gt;Plan&lt;/b&gt; &amp; &quot;Co&quot;');
    expect(email.html).toContain('o&#39;p&lt;x&gt;@test.com');
    expect(email.html).not.toContain('<b>Plan</b>');
    expect(email.html).not.toContain('<x>');
    expect(email.text).toContain('<b>Plan</b> & "Co"');
  });
});

describe('isFirstOperatorPlan', () => {
  it('is true for an account that never had a plan', () => {
    expect(isFirstOperatorPlan({ subscriptionMetadata: null })).toBe(true);
    expect(isFirstOperatorPlan({ subscriptionMetadata: { status: '', subscriptionId: '' } })).toBe(
      true,
    );
    expect(isFirstOperatorPlan({ subscriptionMetadata: { status: '', houses: {} } })).toBe(true);
  });

  it('is false for a returning operator: any earlier subscription or status', () => {
    expect(
      isFirstOperatorPlan({
        subscriptionMetadata: { status: 'canceled', subscriptionId: 'sub_old' },
      }),
    ).toBe(false);
    expect(isFirstOperatorPlan({ subscriptionMetadata: { status: 'canceled' } })).toBe(false);
    expect(
      isFirstOperatorPlan({
        subscriptionMetadata: { status: 'incomplete_expired', subscriptionId: 'sub_x' },
      }),
    ).toBe(false);
    expect(
      isFirstOperatorPlan({ subscriptionMetadata: { status: '', subscriptionId: 'sub_x' } }),
    ).toBe(false);
  });

  it('is false when the record before checkout is unknown', () => {
    expect(isFirstOperatorPlan(undefined)).toBe(false);
  });
});

describe('welcomeNewOperator', () => {
  it('sends one email to the sign-in address from the Regroup sender', async () => {
    await welcomeNewOperator(checkout());
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0]).toMatchObject({
      to: 'op@test.com',
      from: 'admin@regroup-app.com',
      subject: 'Welcome to Regroup',
    });
  });

  it('gives no trial date for a plan that is not trialing', async () => {
    await welcomeNewOperator(checkout({ status: 'active' }));
    expect(mockSendEmail.mock.calls[0][0].text).not.toMatch(/trial/i);
  });

  it('sends nothing to a returning operator', async () => {
    await welcomeNewOperator(
      checkout({
        before: { subscriptionMetadata: { status: 'canceled', subscriptionId: 'sub_old' } },
      }),
    );
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('sends nothing, and does not throw, with no token or no sign-in email', async () => {
    for (const auth of [undefined, {}, { token: {} }, { token: { email: '' } }]) {
      await expect(welcomeNewOperator(checkout({ auth }))).resolves.toBeUndefined();
    }
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('logs a refused send at ERROR without the address', async () => {
    mockSendEmail.mockResolvedValueOnce(false);
    await expect(welcomeNewOperator(checkout())).resolves.toBeUndefined();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'operator_welcome.send_failed',
      expect.objectContaining({ userId: 'user-1' }),
    );
    expect(logged()).not.toContain('op@test.com');
  });

  it('swallows a send that throws, logging no address and no message', async () => {
    mockSendEmail.mockRejectedValueOnce(new Error('failed for op@test.com'));
    await expect(welcomeNewOperator(checkout())).resolves.toBeUndefined();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'operator_welcome.failed',
      expect.objectContaining({ userId: 'user-1' }),
    );
    expect(logged()).not.toContain('op@test.com');
  });

  it('gives up waiting on a send that hangs, so the checkout returns in time', async () => {
    jest.useFakeTimers();
    try {
      mockSendEmail.mockReturnValueOnce(new Promise(() => undefined));
      const done = jest.fn();
      const pending = welcomeNewOperator(checkout()).then(done);
      await jest.advanceTimersByTimeAsync(9_999);
      expect(done).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toHaveBeenCalled();
      expect(mockLogger.error).toHaveBeenCalledWith(
        'operator_welcome.timed_out',
        expect.objectContaining({ userId: 'user-1' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

// The store links are held in three packages. The app's and the web's copies
// are read as text, as the other drift guards here do.
describe('store links match the app and the web', () => {
  const regroup = path.resolve(__dirname, '../../../..');
  const read = (rel: string) => fs.readFileSync(path.join(regroup, rel), 'utf8');

  it('matches mobile/src/config/storeLinks.ts', () => {
    const src = read('mobile/src/config/storeLinks.ts');
    expect(src).toContain(`ios: '${APP_STORE_URL}'`);
    expect(src).toContain(`android: '${PLAY_STORE_URL}'`);
  });

  it("matches the web's app-link landing page", () => {
    const src = read('web/src/app/components/app-link-landing/app-link-landing.component.ts');
    expect(src).toContain(`APP_STORE_URL = '${APP_STORE_URL}'`);
    expect(src).toContain(`PLAY_STORE_URL = '${PLAY_STORE_URL}'`);
  });
});
