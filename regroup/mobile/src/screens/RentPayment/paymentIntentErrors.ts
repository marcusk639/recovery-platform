/**
 * What the rent payment screen shows when the createPaymentIntent callable
 * refuses. The server marks the refusals it wrote for residents with
 * `details.userFacing: true` (the balance cap, autopay still processing,
 * "Please try again shortly"); only those are shown as they are. Anything
 * unmarked keeps the screen's own wording, whatever its code: the SDK's own
 * text (RN Firebase on Android offline: `unavailable`, "UNAVAILABLE"), a
 * vendor's (Stripe's connection errors) or internal wording is not for users.
 * RN Firebase passes the server's `details` through on iOS and Android.
 */

/** The server's message for a refusal it marked user-facing, else null. */
export function paymentIntentServerMessage(error: unknown): string | null {
  const err = (error ?? {}) as { message?: unknown; details?: unknown };
  const details = (err.details ?? {}) as { userFacing?: unknown };
  if (details.userFacing !== true) return null;
  const message =
    typeof err.message === 'string' ? err.message.replace(/^\[[^\]]+\]\s*/, '').trim() : '';
  return message || null;
}
