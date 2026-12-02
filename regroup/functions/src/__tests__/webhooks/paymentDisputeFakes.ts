// Shared fakes for the paymentDisputeEvents suites. Each suite declares its
// own jest.mock calls (they are hoisted per file).
import type Stripe from 'stripe';
import { handlePaymentDisputeEvent } from '../../webhooks/paymentDisputeEvents';

export const ctx = { eventId: 'evt_1', eventType: 'test', deployedLivemode: false };
export const db = { marker: 'db' } as any;

// $800 rent, fee 2950 with a 600 margin: the house's share is 79400.
export function fakeStripe(chargeExtra: Record<string, unknown> = {}) {
  const state = {
    reversals: [] as Array<{
      id: string;
      amount: number;
      currency: string;
      metadata: Record<string, string>;
    }>,
    restores: [] as Array<Record<string, unknown>>,
    transfer: { id: 'tr_1', amount: 80000, amount_reversed: 0, destination: 'acct_house' },
    // What Stripe says the dispute is now: the latest payload unless pinned.
    payload: null as Stripe.Dispute | null,
    pinnedStatus: null as string | null,
  };
  const charge = {
    id: 'ch_1',
    amount: 80000,
    application_fee_amount: 2950,
    transfer: 'tr_1',
    payment_intent: 'pi_1',
    metadata: { houseId: 'house_1', platformMarginCents: '600' },
    payment_method_details: { type: 'card' },
    ...chargeExtra,
  };
  const stripe = {
    __state: state,
    disputes: {
      retrieve: jest.fn(async () => ({
        ...state.payload,
        ...(state.pinnedStatus ? { status: state.pinnedStatus } : {}),
      })),
    },
    charges: { retrieve: jest.fn(async () => charge) },
    transfers: {
      retrieve: jest.fn(async () => ({ ...state.transfer })),
      listReversals: jest.fn(async () => ({ data: state.reversals })),
      createReversal: jest.fn(
        async (_t: string, p: { amount: number; metadata: Record<string, string> }) => {
          const r = {
            id: `trr_${state.reversals.length + 1}`,
            amount: p.amount,
            currency: 'usd',
            metadata: p.metadata,
          };
          state.reversals.push(r);
          state.transfer.amount_reversed += p.amount;
          return r;
        },
      ),
      create: jest.fn(async (p: Record<string, unknown>) => {
        state.restores.push(p);
        return { id: 'tr_back', ...p };
      }),
      list: jest.fn(async (p: { transfer_group?: string }) => ({
        data: state.restores.filter((t) => t.transfer_group === p.transfer_group),
      })),
    },
  } as unknown as Stripe;
  return { stripe, state };
}

export const dispute = (status: string, amount = 80000) =>
  ({
    id: 'dp_1',
    charge: 'ch_1',
    amount,
    status,
    reason: 'fraudulent',
    currency: 'usd',
  }) as unknown as Stripe.Dispute;

export const run = async (
  event: 'created' | 'funds_withdrawn' | 'closed',
  d: Stripe.Dispute,
  s: Stripe,
) => {
  const notify = jest.fn(async (..._a: any[]) => ({ outcome: 'sent' as const, sent: 1 }));
  (s as any).__state.payload = d;
  await handlePaymentDisputeEvent(event, d, { stripe: s, db, ctx, notify });
  return notify;
};
