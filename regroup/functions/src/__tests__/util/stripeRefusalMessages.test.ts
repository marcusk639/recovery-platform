// The checkout and Reactivate refusal messages name the support address
// (owner, 2026-11-29): SUPPORT_EMAIL, read at call time through
// util/supportAddress (the accessor the contact form uses), defaulting to the
// address the site publishes. Plain text: the web shows `message` as-is.
const mockLoggerError = jest.fn();
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: (...a: unknown[]) => mockLoggerError(...a) },
}));

import { stripeRefusalError, stripeRefusalMessages } from '../../util/stripe';
import { supportAddress } from '../../util/supportAddress';

const refusal = (type: string, statusCode: number, param?: string) =>
  Object.assign(new Error('Stripe said something naming op@test.com'), {
    type,
    statusCode,
    ...(param ? { param } : {}),
  });

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.SUPPORT_EMAIL;
});
afterAll(() => {
  delete process.env.SUPPORT_EMAIL;
});

describe('the refusal messages name the support address', () => {
  it('ends the plan and request messages with the default address', () => {
    expect(stripeRefusalMessages()).toEqual({
      checkout: {
        card: 'Your card was declined, and you have not been charged. Please try another card.',
        request:
          "We couldn't start your plan, and you have not been charged. Please try again with another card, or contact support at admin@regroup-app.com if this keeps happening.",
        plan: "This plan can't be started right now, and you have not been charged. Please contact support at admin@regroup-app.com.",
      },
      reactivate: {
        card: 'The card on file was declined, and you have not been charged. Please update your card and try again.',
        request:
          "We couldn't restart your plan, and you have not been charged. Please check the card on file, or contact support at admin@regroup-app.com if this keeps happening.",
        plan: "This plan can't be restarted right now, and you have not been charged. Please contact support at admin@regroup-app.com.",
      },
    });
  });

  it('reads SUPPORT_EMAIL when the refusal is made, not when the module loaded', () => {
    process.env.SUPPORT_EMAIL = ' help@regroup-app.com ';
    const plan = stripeRefusalError(refusal('StripeInvalidRequestError', 400, 'items[0][price]'), 'checkout', 'u1');
    const request = stripeRefusalError(refusal('StripeInvalidRequestError', 400, 'customer'), 'reactivate', 'u1');
    expect(plan?.message).toBe(
      "This plan can't be started right now, and you have not been charged. Please contact support at help@regroup-app.com.",
    );
    expect(request?.message).toBe(
      "We couldn't restart your plan, and you have not been charged. Please check the card on file, or contact support at help@regroup-app.com if this keeps happening.",
    );
  });

  it("falls back to the published address, logged, when SUPPORT_EMAIL isn't an email", () => {
    process.env.SUPPORT_EMAIL = 'help <x@y.z>';
    expect(stripeRefusalMessages().checkout.plan).toContain('contact support at admin@regroup-app.com.');
    expect(mockLoggerError).toHaveBeenCalledWith('support_address.invalid');
  });

  it('leaves the card messages without an address: another card is the fix', () => {
    process.env.SUPPORT_EMAIL = 'help@regroup-app.com';
    const card = stripeRefusalError(refusal('StripeCardError', 402), 'checkout', 'u1');
    expect(card?.message).toBe(stripeRefusalMessages().checkout.card);
    expect(card?.message).not.toContain('@');
  });
});

describe('supportAddress', () => {
  it('is the published address when SUPPORT_EMAIL is unset or blank, without logging', () => {
    expect(supportAddress()).toBe('admin@regroup-app.com');
    process.env.SUPPORT_EMAIL = '   ';
    expect(supportAddress()).toBe('admin@regroup-app.com');
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('is the trimmed SUPPORT_EMAIL when it is an email', () => {
    process.env.SUPPORT_EMAIL = ' help@regroup-app.com ';
    expect(supportAddress()).toBe('help@regroup-app.com');
  });
});
