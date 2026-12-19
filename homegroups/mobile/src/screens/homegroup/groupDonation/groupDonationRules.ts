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

/**
 * Arabic-script keyboards: Arabic-Indic (U+0660-0669) and Persian
 * (U+06F0-06F9) digits become 0-9, the Arabic decimal separator "٫" (U+066B)
 * becomes ".", and the Arabic thousands separator "٬" (U+066C) is dropped.
 */
function toAsciiNumber(text: string): string {
  return text
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, '');
}

/**
 * The card amount field keeps digits and the first decimal point, with at most
 * two decimal places, so "12.50" stays "12.50". The field's
 * keyboardType="numeric" is iOS's decimal pad, which shows the region's
 * decimal separator ("," in many regions, "٫" in Arabic ones) and can type
 * Arabic-Indic or Persian digits; on Android it is a decimal number keyboard
 * whose keys depend on the keyboard app, and React Native filters none of
 * them. So those digits and "٫" are read as ASCII first, and a lone comma
 * followed by at most two digits (and no dot) is the decimal point: "9,99" is
 * 9.99, not 999. Other commas, and every "٬", group thousands.
 */
export function sanitizeCardAmount(text: string): string {
  const ascii = toAsciiNumber(text);
  const decimalComma = /^[^.,]*,\d{0,2}\D*$/.test(ascii);
  const normalized = decimalComma ? ascii.replace(',', '.') : ascii;
  const [whole, ...rest] = normalized.replace(/[^0-9.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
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
