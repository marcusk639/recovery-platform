// sendConfirmationEmail (D20): anyone can create an unverified account for an
// address nobody has registered, so the email must not carry a client link or
// client HTML, and an account may send only a few an hour.
const mockGenerateLink = jest.fn();
jest.mock('firebase-admin', () => ({
  firestore: () => require('../helpers/memFirestore').memDb,
  auth: () => ({ generateEmailVerificationLink: (email: string) => mockGenerateLink(email) }),
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/https', () => ({
  ...jest.requireActual('firebase-functions/v2/https'),
  onCall: (_o: unknown, h?: unknown) => (typeof _o === 'function' ? _o : h),
}));
jest.mock('firebase-functions/params', () => ({
  defineSecret: jest.fn((name: string) => ({ name })),
}));
const mockSendEmail = jest.fn();
jest.mock('../../util/email', () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
  regroupEmail: 'noreply@regroup.test',
}));

import { mem } from '../helpers/memFirestore';
import {
  CONFIRMATION_EMAIL_RATE_LIMIT,
  sendConfirmationEmail,
} from '../../callable/sendConfirmationEmail';

const REAL_LINK = 'https://regroup.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=abc';
const send = (data: Record<string, unknown>, email = 'op@test.com') =>
  (sendConfirmationEmail as unknown as Function)({
    data,
    auth: { uid: 'user-1', token: { email } },
  });
const valid = {
  email: 'op@test.com',
  dynamicLink: 'https://attacker.example/phish',
  name: 'Alice',
};
const sent = () => mockSendEmail.mock.calls[0][0] as { html: string; text: string; to: string };

beforeEach(() => {
  jest.clearAllMocks();
  mem.reset();
  mockGenerateLink.mockResolvedValue(REAL_LINK);
  mockSendEmail.mockResolvedValue(true);
});

describe('sendConfirmationEmail builds its own link', () => {
  it("ignores the client's link and sends Firebase's verification link for the caller", async () => {
    await send(valid);
    expect(mockGenerateLink).toHaveBeenCalledWith('op@test.com');
    const email = sent();
    expect(email.to).toBe('op@test.com');
    expect(email.html).not.toContain('attacker.example');
    expect(email.text).not.toContain('attacker.example');
    expect(email.html).toContain(REAL_LINK.replace(/&/g, '&amp;'));
    expect(email.text).toContain(REAL_LINK);
    // The link carries a one-time code; SendGrid must not rewrite it.
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ clickTracking: false }));
  });

  it('reports a send SendGrid refused instead of succeeding', async () => {
    mockSendEmail.mockResolvedValueOnce(false);
    await expect(send(valid)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('sends nothing when Firebase cannot make the link', async () => {
    mockGenerateLink.mockRejectedValue(
      Object.assign(new Error('no'), { code: 'auth/user-not-found' }),
    );
    await expect(send(valid)).rejects.toMatchObject({ code: 'internal' });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe('sendConfirmationEmail escapes and caps the name', () => {
  it('escapes HTML in the name', async () => {
    // The charset already refuses < and ", so the escape is checked on the
    // characters a name may hold that HTML treats specially.
    await send({ ...valid, name: "D'Angelo" });
    expect(sent().html).toContain('Hi D&#39;Angelo,');
  });

  it.each([
    ['a link', 'Visit https://evil.example'],
    ['a line break', 'Alice\n\nAccount suspended'],
    ['an address', 'mail me@evil.example'],
  ])('refuses a name carrying %s', async (_what, name) => {
    await expect(send({ ...valid, name })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("accepts names in any script, with ' . and -", async () => {
    await send({ ...valid, name: "José O'Brien-Søren Jr." });
    expect(sent().text).toContain("José O'Brien-Søren Jr.");
  });

  it('refuses a name longer than the cap', async () => {
    await expect(send({ ...valid, name: 'x'.repeat(81) })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe('sendConfirmationEmail is rate limited per account', () => {
  it('refuses once the account has sent its allowance this hour', async () => {
    for (let i = 0; i < CONFIRMATION_EMAIL_RATE_LIMIT.max; i++) await send(valid);
    await expect(send(valid)).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(mockSendEmail).toHaveBeenCalledTimes(CONFIRMATION_EMAIL_RATE_LIMIT.max);
  });

  it('refuses another address before counting or sending', async () => {
    await expect(send(valid, 'someone-else@test.com')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(mem.paths('rateLimits/')).toEqual([]);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});
