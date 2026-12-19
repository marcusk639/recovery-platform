/**
 * The pump's bytes are what make the payment suite prove raw-body verification: a
 * webhook that verified JSON.stringify(req.body) instead of req.rawBody would refuse
 * them. These pin that the bytes differ, and that the signature covers those bytes.
 */
import Stripe from 'stripe';
import { signatureHeader, wireBody } from '../harness/eventPump';

const SECRET = 'whsec_unit_test_only';
const event = {
  id: 'evt_unit',
  object: 'event',
  type: 'account.updated',
  account: 'acct_unit',
  data: { object: { id: 'acct_unit', object: 'account' } },
};

describe('the event pump wire format', () => {
  it('sends bytes that differ from a re-serialization of the parsed body', () => {
    const body = wireBody(event);
    expect(JSON.parse(body)).toEqual(event);
    expect(body).not.toBe(JSON.stringify(JSON.parse(body)));
  });

  it('signs the bytes it sends, and only those', () => {
    const body = wireBody(event);
    const header = signatureHeader(body, SECRET);
    const webhooks = new Stripe('sk_test_unit', { apiVersion: '2026-01-28.clover' as never }).webhooks;
    expect(webhooks.constructEvent(body, header, SECRET).id).toBe('evt_unit');
    expect(() => webhooks.constructEvent(JSON.stringify(event), header, SECRET)).toThrow(/signature/i);
  });

  it('dates a signature as asked, so a replay outside the tolerance can be built', () => {
    const body = wireBody(event);
    const old = Math.floor(Date.now() / 1000) - 600;
    expect(signatureHeader(body, SECRET, old)).toMatch(new RegExp(`^t=${old},v1=`));
    const webhooks = new Stripe('sk_test_unit', { apiVersion: '2026-01-28.clover' as never }).webhooks;
    expect(() => webhooks.constructEvent(body, signatureHeader(body, SECRET, old), SECRET)).toThrow(/tolerance/i);
  });
});
