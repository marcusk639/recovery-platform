/**
 * The 12 tier prices SUBSCRIPTION_TIERS (regroup/functions/src/config.ts) sells, as
 * verifyLiveStripe.ts expects them: annual = monthly x 10. Copied rather than imported (that
 * module needs firebase-functions); launchCheckTiers.test.ts keeps this equal to config.ts.
 */
const MONTHLY: Record<string, number> = {
  STRIPE_PRICE_TRAD_STARTER: 6900,
  STRIPE_PRICE_TRAD_PROFESSIONAL: 12900,
  STRIPE_PRICE_TRAD_ENTERPRISE: 24900,
  STRIPE_PRICE_OXFORD_STANDARD: 4900,
  STRIPE_PRICE_OXFORD_PLUS: 8900,
  STRIPE_PRICE_OXFORD_NETWORK: 29900,
};

export type ExpectedPrice = { amount: number; interval: 'month' | 'year' };

export const TIER_PRICES: Readonly<Record<string, ExpectedPrice>> = Object.fromEntries(
  Object.entries(MONTHLY).flatMap(([name, amount]) => [
    [name, { amount, interval: 'month' as const }],
    [`${name}_ANNUAL`, { amount: amount * 10, interval: 'year' as const }],
  ]),
);

export const TIER_PRICE_VARS = Object.keys(TIER_PRICES);

/** Port of functions/src/scripts/writeFunctionsEnv.ts parseEnvText (dotenv subset). */
export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let val = m[2].trim();
    if (val[0] === '"' || val[0] === "'") {
      const end = val.indexOf(val[0], 1);
      val = end === -1 ? val.slice(1) : val.slice(1, end);
    } else {
      const hash = val.indexOf(' #');
      if (hash !== -1) val = val.slice(0, hash).trim();
    }
    out[m[1]] = val;
  }
  return out;
}
