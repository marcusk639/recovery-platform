import type {PaymentLinks} from '../../../types';

/**
 * Pure rules for the donation screen: amount parsing and the payment-app
 * links. Several of these keep behavior the owner has not yet signed off on
 * changing (see the notes on each); they are pinned by tests.
 */

export const SUGGESTED_AMOUNTS = [5, 10, 20, 50];
export const DEFAULT_LINK_AMOUNT = 10;
export const DEFAULT_CARD_AMOUNT = '10';
export const MIN_CARD_CENTS = 50;

export const isSuggestedAmount = (amount: number) =>
  SUGGESTED_AMOUNTS.includes(amount);

/** The custom-chip prompt: whole dollars (cents dropped), or null. */
export function parseCustomAmount(value: string | undefined): number | null {
  const num = parseInt(value || '0', 10);
  return num > 0 ? num : null;
}

/** ",", the Arabic thousands separator "٬" (U+066C) and Arabic comma "،". */
const COMMAS = ',٬،';
/** Space, no-break space, narrow no-break space, thin space. */
const SPACES = ' \u00a0\u202f\u2009';

/** A lone comma with at most two digits after it, and no dot: "9,99". */
const COMMA_DECIMAL = new RegExp(`^[^.${COMMAS}]*[${COMMAS}]\\d{0,2}\\D*$`);
/** "/" between digits, as Persian keyboards type the decimal point. */
const SLASH_DECIMAL = /(\d)\/(?=\d)/g;
/**
 * A space after the whole-dollar digits with at most two digits after it, or
 * a "/" right after them: the next keys decide what it is, so it is kept.
 */
const PENDING_TAIL = new RegExp(`^([^.]*\\d)([${SPACES}]\\d{0,2}|/)$`);
/** A comma or space with a digit on each side, and the digits after it. */
const INNER_SEPARATOR = new RegExp(`\\d([${COMMAS}${SPACES}])(?=(\\d+))`, 'g');

/** Arabic-Indic and Persian digits as 0-9, and "٫" (U+066B) as ".". */
function toAsciiNumber(text: string): string {
  return text
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.');
}

/** Digits and one decimal point (two places), or "" when ambiguous. */
function resolve(text: string): string {
  const groupsThousands = [...text.matchAll(INNER_SEPARATOR)].every(
    ([, , digitsAfter]) => digitsAfter.length === 3,
  );
  if (!groupsThousands) {
    return '';
  }
  const [whole, ...rest] = text.replace(/[^0-9.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
}

/**
 * The card amount field keeps digits and the first decimal point, with at most
 * two decimal places, so "12.50" stays "12.50". The field's
 * keyboardType="numeric" is iOS's decimal pad, which shows the region's
 * decimal separator ("," in many regions, "٫" in Arabic ones) and can type
 * Arabic-Indic or Persian digits; on Android it is a decimal number keyboard
 * whose keys depend on the keyboard app, and React Native filters none of
 * them, nor anything pasted. So:
 * - Arabic-Indic and Persian digits become 0-9, and "٫" is the decimal point;
 * - "/" between digits is the decimal point ("۵/۵۰" is 5.50);
 * - a lone ",", "٬" or "،" before at most two digits (and no dot) is the
 *   decimal point, so "9,99" and "9٬99" are 9.99, not 999;
 * - any other comma, or a space, between digits must group exactly three:
 *   "1,000" and "1 000" are 1000, but "1,5,0" is ambiguous and returns ""
 *   (Pay off) rather than a guess;
 * - a space after the whole dollars with at most two digits after it, or a
 *   trailing "/", is kept as typed (Pay off) until the next keys decide it.
 *
 * The field shows what this returns and sends it back with the next key, so
 * nothing typed is dropped that a later key could need: typing "9 99" or
 * "۵/۵۰" key by key reads the same as pasting it, never 999 or 550.
 */
export function sanitizeCardAmount(text: string): string {
  const slashed = toAsciiNumber(text).replace(SLASH_DECIMAL, '$1.');
  const normalized = COMMA_DECIMAL.test(slashed)
    ? slashed.replace(new RegExp(`[${COMMAS}]`), '.')
    : slashed;
  const pending = normalized.match(PENDING_TAIL);
  if (!pending) {
    return resolve(normalized);
  }
  const head = resolve(pending[1]);
  return head && head + pending[2];
}

/** The card amount in dollars, or NaN when it is empty or not a number. */
export function parseCardDollars(amount: string): number {
  return /^(\d+\.?\d*|\.\d+)$/.test(amount) ? Number(amount) : NaN;
}

/** Pay is enabled from $1 (NaN compares false). */
export const canPayByCard = (amount: string) => parseCardDollars(amount) >= 1;

/** Dollars to whole cents, or null when invalid or below Stripe's minimum. */
export function toCardCents(amount: string): number | null {
  const cents = Math.round(parseCardDollars(amount) * 100);
  return isNaN(cents) || cents < MIN_CARD_CENTS ? null : cents;
}

/** The self-reported amount: dollars and cents, or null if not positive. */
export function parseConfirmedAmount(text: string): number | null {
  const amount = parseFloat(text);
  return isNaN(amount) || amount <= 0 ? null : amount;
}

export type AppLinkKey = Exclude<keyof PaymentLinks, 'zelle'>;

type LinkMethod = {
  testID: string;
  icon: string;
  title: (amount: number) => string;
  subtitle: (handle: string) => string;
};

/** How each payment link is drawn. Order and colors come from groupOverviewRules. */
export const LINK_METHODS: Record<keyof PaymentLinks, LinkMethod> = {
  venmo: {
    testID: 'venmo-button',
    icon: 'V',
    title: amount => `Pay $${amount} with Venmo`,
    subtitle: handle => `@${handle}`,
  },
  cashApp: {
    testID: 'cashapp-button',
    icon: '$',
    title: amount => `Pay $${amount} with Cash App`,
    subtitle: handle => `$${handle}`,
  },
  paypal: {
    testID: 'paypal-button',
    icon: 'P',
    title: amount => `Pay $${amount} with PayPal`,
    subtitle: handle => `paypal.me/${handle}`,
  },
  zelle: {
    testID: 'zelle-button',
    icon: 'Z',
    title: amount => `Send $${amount} via Zelle`,
    subtitle: handle => handle,
  },
};

// Handles go into the URL verbatim (not encoded, prefixes not stripped).
const amountPath = (base: string, amount: number) =>
  amount ? `${base}/${amount}` : base;

/** The link that opens the payment app with the amount filled in. */
export function paymentAppUrl(
  key: AppLinkKey,
  handle: string,
  amount: number,
  groupName: string,
): string {
  if (key === 'venmo') {
    const note = encodeURIComponent(`Donation to ${groupName || 'group'}`);
    const base = `venmo://paycharge?txn=pay&recipients=${handle}&note=${note}`;
    return amount ? `${base}&amount=${amount}` : base;
  }
  return paymentWebUrl(key, handle, amount);
}

/** The web page used when the app can't be opened. Venmo's takes no amount. */
export function paymentWebUrl(
  key: AppLinkKey,
  handle: string,
  amount: number,
): string {
  if (key === 'venmo') {
    return `https://venmo.com/u/${handle}`;
  }
  if (key === 'cashApp') {
    return amountPath(`https://cash.app/$${handle}`, amount);
  }
  return amountPath(`https://paypal.me/${handle}`, amount);
}

/**
 * An error's message for an alert. Like the code it replaces, it throws on a
 * null or undefined rejection rather than masking it.
 */
export const messageOf = (err: unknown) => (err as {message?: string}).message;

export const zelleInstructions = (
  amount: number,
  handle: string,
  groupName: string,
) =>
  `Open your banking app and send $${amount} to:\n\n${handle}\n\nInclude "${groupName}" in the memo.`;
