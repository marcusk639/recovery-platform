import { paymentIntentServerMessage } from '../paymentIntentErrors';

const refusal = (code: unknown, message: unknown, details: unknown = null) =>
  Object.assign(new Error(), { code, message, details });
const MARKED = { userFacing: true };

describe('paymentIntentServerMessage', () => {
  it.each(['failed-precondition', 'unavailable'])(
    "returns the server's %s message when it is marked user-facing",
    (code) => {
      expect(paymentIntentServerMessage(refusal(code, 'Nothing is owed right now.', MARKED))).toBe(
        'Nothing is owed right now.',
      );
    },
  );

  it('drops a bracketed code from a marked message (web SDK prefix on the code too)', () => {
    expect(
      paymentIntentServerMessage(
        refusal(
          'functions/failed-precondition',
          '[functions/failed-precondition] An autopay payment of $500.00 is still processing.',
          MARKED,
        ),
      ),
    ).toBe('An autopay payment of $500.00 is still processing.');
  });

  it.each<[string, unknown, unknown, unknown]>([
    ['Android offline (bare UNAVAILABLE)', 'unavailable', 'UNAVAILABLE', null],
    [
      'a Stripe connection error',
      'unavailable',
      'An error occurred with our connection to Stripe. Request was retried 2 times.',
      null,
    ],
    ['internal wording', 'failed-precondition', 'House has no active Stripe account', null],
    ['an internal error', 'internal', 'An unexpected error occurred', null],
    ['a marker that is not exactly true', 'failed-precondition', 'Text', { userFacing: 'true' }],
  ])('returns null for %s', (_l, code, message, details) => {
    expect(paymentIntentServerMessage(refusal(code, message, details))).toBeNull();
  });

  it('returns null with no message, or for something that is not an error', () => {
    expect(paymentIntentServerMessage(refusal('unavailable', '', MARKED))).toBeNull();
    expect(paymentIntentServerMessage(refusal('unavailable', 42, MARKED))).toBeNull();
    expect(paymentIntentServerMessage(null)).toBeNull();
    expect(paymentIntentServerMessage('failed-precondition')).toBeNull();
  });
});
