import Stripe from 'stripe';
import { pinnedStripeApiVersion } from '../../launchConfig';
import {
  FUNCTIONS_BASE,
  LOCAL_CONNECT_WEBHOOK_SECRET_FILE,
  LOCAL_WEBHOOK_SECRET_FILE,
  readConfigFile,
} from './guards';

const PATHS = { platform: 'stripeEvents', connect: 'handleStripeConnectWebhook' } as const;
export type Endpoint = keyof typeof PATHS;
const SECRET_FILES: Record<Endpoint, string> = {
  platform: LOCAL_WEBHOOK_SECRET_FILE,
  connect: LOCAL_CONNECT_WEBHOOK_SECRET_FILE,
};
const RELATED_FIELDS = ['id', 'customer', 'subscription', 'payment_intent', 'charge', 'account'];

/** The endpoint's signing secret, as the emulator holds it (assertEmulatorSecrets). Never logged. */
export const endpointSecret = (endpoint: Endpoint): string => readConfigFile(SECRET_FILES[endpoint]);

/**
 * The bytes the pump sends: pretty-printed, as Stripe sends events. They differ from
 * JSON.stringify of the parsed body, so a webhook that verified a re-serialized body
 * instead of the raw one would refuse every delivery in the suite.
 */
export const wireBody = (event: object): string => JSON.stringify(event, null, 2);

/** A Stripe-Signature header over `payload`; `timestamp` (seconds) defaults to now. */
export const signatureHeader = (payload: string, secret: string, timestamp?: number): string =>
  Stripe.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) });

/** Posts a body with a given signature header to the emulated endpoint. */
export async function post(
  endpoint: Endpoint,
  body: string,
  signature: string,
): Promise<{ status: number; body: string }> {
  const res = await fetch(`${FUNCTIONS_BASE}/${PATHS[endpoint]}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    body,
  });
  return { status: res.status, body: await res.text() };
}

/**
 * Signs an event the way Stripe does and posts it to the emulated webhook, with that
 * endpoint's own secret unless `secret` says otherwise.
 */
export async function deliver(
  event: Stripe.Event | object,
  opts: { endpoint?: Endpoint; secret?: string; timestamp?: number } = {},
): Promise<{ status: number; body: string }> {
  const endpoint = opts.endpoint ?? 'platform';
  const payload = wireBody(event);
  const secret = opts.secret ?? endpointSecret(endpoint);
  return post(endpoint, payload, signatureHeader(payload, secret, opts.timestamp));
}

function relatesTo(event: Stripe.Event, objectId: string): boolean {
  const object = event.data.object as unknown as Record<string, unknown>;
  return (
    RELATED_FIELDS.some((field) => object[field] === objectId) || (event.account ?? '') === objectId
  );
}

async function listSince(stripe: Stripe, since: number, types?: string[]): Promise<Stripe.Event[]> {
  const events: Stripe.Event[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.events.list({
      created: { gte: since },
      limit: 100,
      ...(types ? { types } : {}),
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    events.push(...page.data);
    if (!page.has_more) return events;
    startingAfter = page.data[page.data.length - 1].id;
  }
}

/**
 * The object's events since `since`, oldest first, once the list has stopped
 * growing. Tests decide what to deliver and when. Throws on an event rendered in
 * another API version, so a test can't pass on a payload production wouldn't get,
 * and at the deadline if no event arrived or the list never settled. `settleMs: 0`
 * returns what is listed now, which may be nothing.
 */
export async function fetchEvents(
  stripe: Stripe,
  opts: {
    since: number;
    objectId: string;
    types?: string[];
    settleMs?: number;
    timeoutMs?: number;
  },
): Promise<Stripe.Event[]> {
  const { since, objectId, types, settleMs = 2000, timeoutMs = 30000 } = opts;
  const pinned = pinnedStripeApiVersion();
  const deadline = Date.now() + timeoutMs;
  let previous = -1;
  for (;;) {
    const events = (await listSince(stripe, since, types)).filter((e) => relatesTo(e, objectId));
    for (const event of events) {
      if (event.api_version !== pinned) {
        throw new Error(
          `${event.id} is rendered in API version ${event.api_version}, not the pinned ${pinned}.`,
        );
      }
    }
    if (settleMs === 0 || (events.length > 0 && events.length === previous)) {
      // Stripe lists newest first. Reversed, a stable sort keeps its order within a
      // second; ids are random, so comparing them would shuffle same-second events.
      return events.reverse().sort((a, b) => a.created - b.created);
    }
    if (Date.now() > deadline) {
      throw new Error(
        `${objectId}: ${events.length} events, and not settled after ${timeoutMs} ms`,
      );
    }
    previous = events.length;
    await new Promise((resolve) => setTimeout(resolve, settleMs));
  }
}
