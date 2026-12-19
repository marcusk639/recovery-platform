// subscribeToNewsletter (OD-11): a public, rate-limited, idempotent homepage
// signup into the server-only newsletter-subscribers collection.
jest.mock('firebase-admin', () => ({
  firestore: () => require('../helpers/memFirestore').memDb,
}));
jest.mock('firebase-admin/firestore', () => ({
  ...jest.requireActual('firebase-admin/firestore'),
  FieldValue: require('../helpers/memFirestore').fieldValue,
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/https', () => ({
  ...jest.requireActual('firebase-functions/v2/https'),
  onCall: (_o: unknown, h?: unknown) => (typeof _o === 'function' ? _o : h),
}));

import { logger } from 'firebase-functions';
import { mem } from '../helpers/memFirestore';
import {
  NEWSLETTER_COLLECTION,
  NEWSLETTER_RATE_LIMITS,
  newsletterDocId,
  subscribeToNewsletter,
} from '../../callable/newsletter';

const subscribe = (data: unknown, ip = '203.0.113.7') =>
  (subscribeToNewsletter as unknown as Function)({ data, rawRequest: { ip, headers: {} } });
const docPath = (email: string) => `${NEWSLETTER_COLLECTION}/${newsletterDocId(email)}`;

beforeEach(() => {
  jest.clearAllMocks();
  mem.reset();
});

describe('subscribeToNewsletter', () => {
  it('stores a valid address once, trimmed and lowercased, keyed by its hash', async () => {
    await expect(subscribe({ email: '  Reader@Example.COM ' })).resolves.toEqual({ ok: true });
    expect(mem.get(docPath('reader@example.com'))).toMatchObject({
      email: 'reader@example.com',
      source: 'web-homepage',
      createdAt: expect.anything(),
    });
    expect(mem.paths(`${NEWSLETTER_COLLECTION}/`)).toHaveLength(1);
    // Never the old shared doc.
    expect(mem.paths('subscriptions/')).toEqual([]);
  });

  it('answers a repeat signup the same way and changes nothing', async () => {
    await subscribe({ email: 'reader@example.com' });
    const first = mem.get(docPath('reader@example.com'));
    await expect(subscribe({ email: 'READER@example.com' })).resolves.toEqual({ ok: true });
    expect(mem.get(docPath('reader@example.com'))).toEqual(first);
    expect(mem.paths(`${NEWSLETTER_COLLECTION}/`)).toHaveLength(1);
  });

  it.each([
    [{ email: 'not-an-email' }],
    [{ email: '' }],
    [{ email: 42 }],
    [{}],
    [null],
    [{ email: `${'a'.repeat(250)}@example.com` }],
  ])('refuses %p with a generic error and stores nothing', async (data) => {
    await expect(subscribe(data)).rejects.toMatchObject({
      code: 'invalid-argument',
      message: 'Please enter a valid email address.',
    });
    expect(mem.paths(`${NEWSLETTER_COLLECTION}/`)).toEqual([]);
  });

  it('limits signups from one IP', async () => {
    for (let i = 0; i < NEWSLETTER_RATE_LIMITS.ip.max; i++) {
      await subscribe({ email: `reader${i}@example.com` });
    }
    await expect(subscribe({ email: 'one-more@example.com' })).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    expect(mem.get(docPath('one-more@example.com'))).toBeUndefined();
    // Another IP is not held up.
    await expect(subscribe({ email: 'one-more@example.com' }, '198.51.100.9')).resolves.toEqual({ ok: true });
  });

  it('limits signups for one address across IPs', async () => {
    for (let i = 0; i < NEWSLETTER_RATE_LIMITS.email.max; i++) {
      await subscribe({ email: 'reader@example.com' }, `198.51.100.${i}`);
    }
    await expect(subscribe({ email: 'Reader@example.com' }, '192.0.2.1')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
  });

  it('logs no address or IP when a limit is hit', async () => {
    for (let i = 0; i < NEWSLETTER_RATE_LIMITS.email.max; i++) {
      await subscribe({ email: 'reader@example.com' }, `198.51.100.${i}`);
    }
    await expect(subscribe({ email: 'reader@example.com' }, '192.0.2.1')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    for (let i = 0; i < NEWSLETTER_RATE_LIMITS.ip.max; i++) {
      await subscribe({ email: `x${i}@example.com` }, '192.0.2.50');
    }
    await expect(subscribe({ email: 'y@example.com' }, '192.0.2.50')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    const logged = JSON.stringify([
      (logger.warn as jest.Mock).mock.calls,
      (logger.info as jest.Mock).mock.calls,
      (logger.error as jest.Mock).mock.calls,
    ]);
    expect((logger.warn as jest.Mock).mock.calls.length).toBeGreaterThan(0);
    expect(logged).not.toMatch(/@|192\.0\.2|198\.51\.100/);
  });

  it('ignores a client-sent X-Forwarded-For when choosing the IP bucket', async () => {
    const call = (fake: string) =>
      (subscribeToNewsletter as unknown as Function)({
        data: { email: `${fake}@example.com` },
        rawRequest: { ip: '203.0.113.7', headers: { 'x-forwarded-for': `10.0.0.${fake}` } },
      });
    for (let i = 0; i < NEWSLETTER_RATE_LIMITS.ip.max; i++) await call(String(i));
    await expect(call('99')).rejects.toMatchObject({ code: 'resource-exhausted' });
  });

  it('logs no address or IP, and keeps neither in a counter id', async () => {
    await subscribe({ email: 'reader@example.com' });
    const logged = JSON.stringify((logger.info as jest.Mock).mock.calls);
    expect(logged).not.toContain('reader@example.com');
    expect(logged).not.toContain('203.0.113.7');
    const ids = mem.paths('');
    expect(ids.join(' ')).not.toContain('reader@example.com');
    expect(ids.join(' ')).not.toContain('203.0.113.7');
  });
});
