// src/__tests__/callable/invitations.test.ts

jest.mock('firebase-functions/v2/https', () => {
  const actual = jest.requireActual('firebase-functions/v2/https');
  return {
    ...actual,
    onCall: (_opts: any, handler?: Function) => (typeof _opts === 'function' ? _opts : handler),
  };
});

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

// The CF reads houses + writes invitations via admin.firestore().
const mockHouseGet = jest.fn();
const mockInvitationsSet = jest.fn();
const mockInvitationsDocGet = jest.fn();
const mockInvitationsDocUpdate = jest.fn();
const mockInvitationsDocDelete = jest.fn().mockResolvedValue(undefined);
// Stable refs so redeem tests can assert on these — the `auth: jest.fn(() => …)`
// pattern would otherwise return a fresh setCustomUserClaims jest.fn per call,
// making assertions impossible. mockCreateClaims is mocked via its own
// jest.mock factory below.
const mockSetCustomUserClaims = jest.fn();
const mockCreateClaims = jest.fn();
// redeemInvitation grants every claim of the role in ONE addHouseRoles call.
const mockAddHouseRoles = jest.fn().mockResolvedValue(undefined);
// The tier is recorded with grantCompletedAt in util/admission.completeGrant
// (covered on a real store in redeemAdmission.test.ts).
const mockCompleteGrant = jest.fn().mockResolvedValue(undefined);

// Guest docs read by the NARR tier check (is the inviter a resident?), and
// the admission-ticket writes made inside redeemInvitation's transaction.
const mockGuestDocs: Array<Record<string, unknown>> = [];
const mockTicketSet = jest.fn();
const mockTicketGet = jest.fn().mockResolvedValue({ exists: false });
const mockTicketDelete = jest.fn();

// Residents living in the house now, for the resident cap (util/residentCapacity):
// accounts with a house-roles record and the guest claim for the house.
let mockResidentCount = 0;
const mockResidentUid = (i: number) => `resident-${i}`;

jest.mock('firebase-admin', () => ({
  auth: jest.fn(() => ({
    setCustomUserClaims: mockSetCustomUserClaims,
    getUsers: async (ids: Array<{ uid: string }>) => ({
      users: ids.map(({ uid }) => ({ uid, customClaims: { guest: { 'house-1': true } } })),
    }),
  })),
  firestore: () => ({
    // A transaction runs its reads and writes against the same doc mocks.
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => unknown }) => ref.get(),
        update: (ref: { update: (d: unknown) => unknown }, d: unknown) => ref.update(d),
        set: (ref: { set: (d: unknown) => unknown }, d: unknown) => ref.set(d),
        delete: (ref: { delete: () => unknown }) => ref.delete(),
      }),
    collection: (name: string) => {
      if (name === 'guests')
        return {
          where: () => ({
            get: async () => ({ docs: mockGuestDocs.map((d) => ({ data: () => d })) }),
          }),
        };
      if (name === 'admission-tickets')
        return {
          doc: (id: string) => ({
            id,
            get: mockTicketGet,
            set: (d: unknown) => mockTicketSet(id, d),
            delete: mockTicketDelete,
          }),
        };
      if (name === 'houses') return { doc: (_id: string) => ({ get: mockHouseGet }) };
      // The resident cap's reads, made in its transaction.
      if (name === 'users')
        return {
          doc: (id: string) => ({
            get: async () => {
              const user = await mockGetUser(id);
              return { exists: !!user, data: () => user };
            },
          }),
        };
      if (name === 'house-roles')
        return {
          where: (_f: string, _op: string, houseId: string) => ({
            get: async () => ({
              docs: Array.from({ length: houseId === 'house-1' ? mockResidentCount : 0 }, (_, i) => ({
                id: `${houseId}_${mockResidentUid(i)}`,
                data: () => ({ houseId, tier: 'resident' }),
              })),
            }),
          }),
        };
      if (name === 'invitations')
        return {
          where: (_f: string, _op: string, houseId: string) => ({
            get: async () => ({
              docs: ((await mockGetInvitationsForHouse(houseId)) ?? []).map(
                (d: Record<string, unknown>) => ({ id: d.id ?? d.token, data: () => d }),
              ),
            }),
          }),
          doc: (id: string) => ({
            get: mockInvitationsDocGet,
            set: mockInvitationsSet,
            update: mockInvitationsDocUpdate,
            delete: () => mockInvitationsDocDelete(id),
          }),
        };
      return {};
    },
  }),
}));

// NARR tier limits are exercised end to end in narrTiers.test.ts; here the
// inviter is the owner unless a test says otherwise.
const mockHouseTierOf = jest.fn().mockResolvedValue('owner');
// The primary owner record (util/houseRoles) names owner-uid in these tests.
jest.mock('../../util/houseRoles', () => ({
  ...jest.requireActual('../../util/houseRoles'),
  houseTierOf: (...args: unknown[]) => mockHouseTierOf(...args),
  isPrimaryOwner: async (_houseId: string, uid: string) => uid === 'owner-uid',
  // The subscription holder (primary owner record) mirrors the mocked house's owner.
  primaryOwnerUid: async (houseId: string) =>
    (await mockGetHouse(houseId))?.ownerId ??
    (await mockHouseGet())?.data?.()?.ownerId ??
    null,
}));
// Invitee and inviter checks are covered on a real store in redeemAdmission.test.ts.
jest.mock('../../util/invitationChecks', () => ({
  assertInviteeMayBeInvited: jest.fn(async () => undefined),
  assertInviterStillMayIssue: jest.fn(async () => undefined),
  assertRedeemerMayAccept: jest.fn(async () => undefined),
}));
jest.mock('../../util/admission', () => ({
  ...jest.requireActual('../../util/admission'),
  completeGrant: (...args: unknown[]) => mockCompleteGrant(...args),
}));

jest.mock('../../util/claims', () => ({
  createClaims: (...args: unknown[]) => mockCreateClaims(...args),
  addHouseRoles: (...args: unknown[]) => mockAddHouseRoles(...args),
}));

// Resident-capacity dependencies (util/residentCapacity.ts -> api/firestore.ts).
// Defaults resolve to "unresolvable limit" for every test unless a test
// explicitly configures subscription metadata — see beforeEach below.
const mockGetHouse = jest.fn();
const mockGetUser = jest.fn();
const mockGetInvitationsForHouse = jest.fn();
const mockUpdateUser = jest.fn();
let mockOccupancyFails = false;
jest.mock('../../api/firestore', () => ({
  getHouse: (...args: unknown[]) => mockGetHouse(...args),
  getUser: (...args: unknown[]) => mockGetUser(...args),
  getInvitationsForHouse: (...args: unknown[]) => mockGetInvitationsForHouse(...args),
  updateUser: (...args: unknown[]) => mockUpdateUser(...args),
  houseCollection: { doc: (id: string) => ({ id }) },
}));
// Occupancy is written through changeSubscriptionHouses (tested in
// subscriptionMetadataWrites.test.ts); here it applies to the mocked owner and
// records the result on mockUpdateUser, as the write these tests check for. A
// house read in its transaction exists when mockGetHouse returns one.
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  changeSubscriptionHouses: async (
    uid: string,
    change: (
      h: Record<string, { numberOfGuests: number }>,
      meta: object,
      tx: unknown,
    ) => object | Promise<object>,
  ) => {
    if (mockOccupancyFails) throw new Error('ABORTED: transaction contention');
    const meta = (await mockGetUser(uid))?.subscriptionMetadata ?? {};
    const tx = { get: async (ref: { id: string }) => ({ exists: !!(await mockGetHouse(ref.id)) }) };
    const houses = await change(meta.houses ?? {}, meta, tx);
    await mockUpdateUser(uid, { subscriptionMetadata: { ...meta, houses } });
    return houses;
  },
}));

// Token util — deterministic for testing.
jest.mock('../../util/tokens', () => ({
  generateInvitationToken: () => 'TEST_TOKEN_FIXED',
}));

// Email helper — verify the CF calls it with the right args, don't
// actually send mail.
const mockEnforceHouseEntitlement = jest.fn();
jest.mock('../../util/entitlement', () => ({
  enforceHouseEntitlement: (...args: any[]) =>
    mockEnforceHouseEntitlement(...args),
}));

// Resolves true (sent) unless a test says otherwise; createInvitation refuses
// only on false, so a bare jest.fn() resolving undefined would hide a loosened check.
const mockSendOneInviteEmail = jest.fn().mockResolvedValue(true);
jest.mock('../../util/inviteEmails', () => ({
  sendOneInviteEmail: (...args: unknown[]) => mockSendOneInviteEmail(...args),
}));

import { createInvitation, redeemInvitation, buildInviteLink, webBaseUrl, resetWebBaseUrlWarning } from '../../callable/invitations';

const fakeAuth = { uid: 'inviter-uid', token: { email: 'inviter@x.com' } };
const call = (fn: unknown, data: unknown, auth: object | null = fakeAuth) =>
  (fn as Function)({ data, auth: auth ?? undefined });

beforeEach(() => {
  jest.clearAllMocks();
  // Default: capacity check resolves nothing -> "unresolvable limit, allow"
  // for every test that doesn't touch resident capacity directly.
  mockGetHouse.mockResolvedValue(undefined);
  mockGetUser.mockResolvedValue(undefined);
  mockGetInvitationsForHouse.mockResolvedValue([]);
  mockResidentCount = 0;
});

describe('createInvitation — happy path', () => {
  it('admin of the house writes an invitation doc and returns the token', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({
        ownerId: 'someone-else',
        adminIds: ['inviter-admin-id'],
      }),
    });

    const result = await call(
      createInvitation,
      {
        email: 'newadmin@x.com',
        houseId: 'house-1',
        role: 'admin',
      },
      { uid: 'inviter-uid', token: { admin: { 'house-1': true } } },
    );

    expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
    expect(mockInvitationsSet).toHaveBeenCalledTimes(1);
    const [doc] = mockInvitationsSet.mock.calls[0];
    expect(doc).toMatchObject({
      token: 'TEST_TOKEN_FIXED',
      inviterUid: 'inviter-uid',
      houseId: 'house-1',
      role: 'admin',
      invitedEmail: 'newadmin@x.com',
    });
    expect(doc.expiresAt).toEqual(expect.any(String));
    expect(mockSendOneInviteEmail).toHaveBeenCalledTimes(1);
    // The emailed link is an https app link on the web origin (default prod).
    expect(mockSendOneInviteEmail.mock.calls[0][0].inviteLink).toBe(
      'https://regroup-app.com/invite#token=TEST_TOKEN_FIXED',
    );
  });

  it('builds the invite link on WEB_BASE_URL when it is set (trailing slash trimmed)', async () => {
    const prev = process.env.WEB_BASE_URL;
    process.env.WEB_BASE_URL = 'https://regroup-e2e.web.app/';
    try {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'h', role: 'admin' },
        { uid: 'owner-uid', token: {} },
      );
      expect(mockSendOneInviteEmail.mock.calls[0][0].inviteLink).toBe(
        'https://regroup-e2e.web.app/invite#token=TEST_TOKEN_FIXED',
      );
    } finally {
      if (prev === undefined) delete process.env.WEB_BASE_URL;
      else process.env.WEB_BASE_URL = prev;
    }
  });

  describe('webBaseUrl', () => {
    const OLD = { ...process.env };
    const { logger } = require('firebase-functions');
    beforeEach(() => {
      jest.clearAllMocks();
      resetWebBaseUrlWarning();
      delete process.env.WEB_BASE_URL;
      process.env.GCLOUD_PROJECT = 'phoenix-cleanhouse';
    });
    afterAll(() => {
      process.env = { ...OLD };
    });

    it('missing: default origin, silent in production', () => {
      expect(webBaseUrl()).toBe('https://regroup-app.com');
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('missing outside production: default origin and one warning (no PII)', () => {
      process.env.GCLOUD_PROJECT = 'regroup-e2e';
      expect(webBaseUrl()).toBe('https://regroup-app.com');
      expect(webBaseUrl()).toBe('https://regroup-app.com');
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logger.warn.mock.calls[0])).toMatch(/WEB_BASE_URL/);
    });

    it.each([
      ['scheme-less', 'regroup-e2e.web.app'],
      ['http on a real host', 'http://regroup-e2e.web.app'],
      ['with a path', 'https://regroup-e2e.web.app/app'],
      ['with a query', 'https://regroup-e2e.web.app?x=1'],
      ['garbage', 'not a url'],
    ])('invalid (%s): falls back to the default and logs a config error', (_n, v) => {
      process.env.WEB_BASE_URL = v;
      expect(webBaseUrl()).toBe('https://regroup-app.com');
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logger.error.mock.calls[0])).not.toContain(v);
    });

    it('valid staging origin (trailing slash ok)', () => {
      process.env.WEB_BASE_URL = 'https://regroup-e2e.web.app/';
      expect(webBaseUrl()).toBe('https://regroup-e2e.web.app');
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('allows http only for localhost and 127.0.0.1', () => {
      process.env.WEB_BASE_URL = 'http://localhost:5000';
      expect(webBaseUrl()).toBe('http://localhost:5000');
      process.env.WEB_BASE_URL = 'http://127.0.0.1:5000';
      expect(webBaseUrl()).toBe('http://127.0.0.1:5000');
    });
  });

  it('buildInviteLink encodes the token on the given origin', () => {
    expect(buildInviteLink('t 1', 'https://regroup-e2e.web.app')).toBe(
      'https://regroup-e2e.web.app/invite#token=t%201',
    );
  });

  // A browser never sends the fragment, so the token stays out of the Hosting
  // and Cloud Run request logs and out of any Referer header.
  it('buildInviteLink keeps the token out of the part of the URL a server receives', () => {
    const url = new URL(buildInviteLink('tok-1', 'https://regroup-app.com'));
    expect(url.pathname).toBe('/invite');
    expect(url.search).toBe('');
    expect(url.hash).toBe('#token=tok-1');
  });

  it('omits initialPhase from the doc when not provided (Firestore rejects undefined values)', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'owner-uid' }),
    });
    await call(
      createInvitation,
      { email: 'x@x.com', houseId: 'h', role: 'admin' },
      { uid: 'owner-uid', token: {} },
    );
    const [doc] = mockInvitationsSet.mock.calls[0];
    expect(doc).not.toHaveProperty('initialPhase');
    expect(doc).toMatchObject({
      token: 'TEST_TOKEN_FIXED',
      inviterUid: 'owner-uid',
      houseId: 'h',
      role: 'admin',
      invitedEmail: 'x@x.com',
    });
  });

  it('includes initialPhase in the doc when provided', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'owner-uid' }),
    });
    await call(
      createInvitation,
      {
        email: 'guest@x.com',
        houseId: 'h',
        role: 'guest',
        initialPhase: 'Phase 1',
      },
      { uid: 'owner-uid', token: {} },
    );
    const [doc] = mockInvitationsSet.mock.calls[0];
    expect(doc).toHaveProperty('initialPhase', 'Phase 1');
    expect(doc).toMatchObject({
      token: 'TEST_TOKEN_FIXED',
      inviterUid: 'owner-uid',
      houseId: 'h',
      role: 'guest',
      invitedEmail: 'guest@x.com',
    });
  });
});

describe('createInvitation — denials', () => {
  it('DENY unauthenticated caller', async () => {
    await expect(
      call(createInvitation, { email: 'x@x.com', houseId: 'h', role: 'admin' }, null),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(mockInvitationsSet).not.toHaveBeenCalled();
  });

  it('DENY caller who is neither owner nor admin/superAdmin of the house', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'someone-else' }),
    });
    await expect(
      call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'admin' },
        { uid: 'random-uid', token: { admin: { 'house-OTHER': true } } },
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(mockInvitationsSet).not.toHaveBeenCalled();
  });

  it('DENY house that does not exist', async () => {
    mockHouseGet.mockResolvedValue({ exists: false });
    await expect(
      call(createInvitation, { email: 'x@x.com', houseId: 'ghost', role: 'admin' }, fakeAuth),
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('REJECT invalid role at schema boundary', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'inviter-uid' }),
    });
    await expect(
      call(
        createInvitation,
        { email: 'x@x.com', houseId: 'h', role: 'superAdmin' as any },
        fakeAuth,
      ),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('ALLOW owner (token admin claim absent) — owner is the setup-wizard self-service path', async () => {
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'owner-uid' }),
    });
    const result = await call(
      createInvitation,
      { email: 'x@x.com', houseId: 'h', role: 'admin' },
      { uid: 'owner-uid', token: {} }, // no admin claim yet
    );
    expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
  });
});

describe('peekInvitation', () => {
  it('returns role/email/houseId/initialPhase for a valid token', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        token: 'TEST_TOKEN_FIXED',
        inviterUid: 'inviter-uid',
        houseId: 'house-1',
        role: 'guest',
        invitedEmail: 'guest@x.com',
        initialPhase: 'Phase 1',
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
        createdAt: new Date().toISOString(),
      }),
    });

    const { peekInvitation } = require('../../callable/invitations');
    const result = await call(
      peekInvitation,
      { token: 'TEST_TOKEN_FIXED' },
      null, // peek is unauthenticated — the token IS the credential
    );
    expect(result).toEqual({
      houseId: 'house-1',
      role: 'guest',
      invitedEmail: 'guest@x.com',
      initialPhase: 'Phase 1',
      expiresAt: expect.any(String),
    });
  });

  it('DENY: token does not exist (404 with generic message)', async () => {
    mockInvitationsDocGet.mockResolvedValue({ exists: false });
    const { peekInvitation } = require('../../callable/invitations');
    await expect(call(peekInvitation, { token: 'MISSING' }, null)).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('DENY: token already redeemed', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        token: 'T',
        inviterUid: 'i',
        houseId: 'h',
        role: 'guest',
        invitedEmail: 'x@x.com',
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
        createdAt: new Date().toISOString(),
        redeemedAt: new Date().toISOString(),
        redeemedByUid: 'someone',
      }),
    });
    const { peekInvitation } = require('../../callable/invitations');
    await expect(call(peekInvitation, { token: 'T' }, null)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });

  it('DENY: token expired', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        token: 'T',
        inviterUid: 'i',
        houseId: 'h',
        role: 'guest',
        invitedEmail: 'x@x.com',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        createdAt: new Date().toISOString(),
      }),
    });
    const { peekInvitation } = require('../../callable/invitations');
    await expect(call(peekInvitation, { token: 'T' }, null)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });
});

describe('redeemInvitation', () => {
  const VALID = {
    token: 'TEST_TOKEN_FIXED',
    inviterUid: 'inviter-uid',
    houseId: 'house-1',
    role: 'admin' as const,
    invitedEmail: 'alice@x.com',
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    createdAt: new Date().toISOString(),
  };

  it('happy path: sets claims from the invitation doc and marks redeemed', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ ...VALID }),
    });
    mockCreateClaims.mockResolvedValue({ admin: ['house-1'] });
    mockSetCustomUserClaims.mockResolvedValue(undefined);

    const result = await call(
      redeemInvitation,
      { token: 'TEST_TOKEN_FIXED' },
      { uid: 'alice-uid', token: { email: 'alice@x.com' } },
    );

    expect(mockAddHouseRoles).toHaveBeenCalledWith('alice-uid', ['house-1'], ['admin']);
    expect(mockCompleteGrant).toHaveBeenCalledWith(
      'TEST_TOKEN_FIXED',
      expect.objectContaining({ houseId: 'house-1' }),
      'alice-uid',
      'manager',
    );
    expect(mockInvitationsDocUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        redeemedAt: expect.any(String),
        redeemedByUid: 'alice-uid',
      }),
    );
    expect(result).toEqual({ houseId: 'house-1', role: 'admin' });
  });

  it('DENY: caller email does not match invitation email (case-insensitive)', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ ...VALID }),
    });
    await expect(
      call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'attacker-uid', token: { email: 'attacker@x.com' } },
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(mockInvitationsDocUpdate).not.toHaveBeenCalled();
    expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    expect(mockAddHouseRoles).not.toHaveBeenCalled();
  });

  it('DENY: already redeemed', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        ...VALID,
        redeemedAt: new Date().toISOString(),
        redeemedByUid: 'someone-else',
      }),
    });
    await expect(
      call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      ),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('DENY: expired', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        ...VALID,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    });
    await expect(
      call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      ),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('DENY: unauthenticated', async () => {
    await expect(call(redeemInvitation, { token: 'T' }, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('DENY: token not found', async () => {
    mockInvitationsDocGet.mockResolvedValue({ exists: false });
    await expect(
      call(
        redeemInvitation,
        { token: 'GHOST' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      ),
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('role=guest maps to a guest claim (not admin)', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ ...VALID, role: 'guest' }),
    });
    mockCreateClaims.mockResolvedValue({ guest: ['house-1'] });
    await call(
      redeemInvitation,
      { token: 'T' },
      { uid: 'alice-uid', token: { email: 'alice@x.com' } },
    );
    expect(mockAddHouseRoles).toHaveBeenCalledWith('alice-uid', ['house-1'], ['guest']);
    expect(mockCompleteGrant).toHaveBeenCalledWith('T', expect.anything(), 'alice-uid', 'resident');
  });

  it('role=senior-peer maps to BOTH guest and admin claims', async () => {
    mockInvitationsDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ ...VALID, role: 'senior-peer' }),
    });
    mockCreateClaims.mockResolvedValue({ guest: ['house-1'] });
    await call(
      redeemInvitation,
      { token: 'T' },
      { uid: 'alice-uid', token: { email: 'alice@x.com' } },
    );
    // One claims write: both roles or neither.
    expect(mockAddHouseRoles).toHaveBeenCalledTimes(1);
    expect(mockAddHouseRoles).toHaveBeenCalledWith('alice-uid', ['house-1'], ['guest', 'admin']);
    expect(mockCompleteGrant).toHaveBeenCalledWith('T', expect.anything(), 'alice-uid', 'peerLeader');
  });
});

describe('resident capacity enforcement', () => {
  const future = () => new Date(Date.now() + 86400_000).toISOString();

  // existing = accepted residents already tracked on the subscription;
  // maxResidents = the persisted plan cap (null = unlimited).
  const ownerMeta = (maxResidents: number | null, existing: number) => ({
    tier: 'starter',
    maxResidents,
    houses: { 'house-1': { numberOfGuests: existing } },
  });
  // The plan, and `existing` residents living in the house (the cap counts
  // these; the numberOfGuests counter is only incremented at redeem).
  const withPlan = (maxResidents: number | null, existing: number) => {
    mockGetUser.mockResolvedValue({ subscriptionMetadata: ownerMeta(maxResidents, existing) });
    mockResidentCount = existing;
  };

  describe('createInvitation', () => {
    it('DENY: refused when existing residents are already at the limit', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      withPlan(10, 10);

      await expect(
        call(
          createInvitation,
          { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
          { uid: 'owner-uid', token: {} },
        ),
      ).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(mockInvitationsSet).not.toHaveBeenCalled();
    });

    // OD-2: the cap counts the residents living there now, not the stored
    // numberOfGuests counter, which no departure ever lowered.
    it('ALLOW: a house that was full and whose residents all left can invite again', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      mockGetUser.mockResolvedValue({ subscriptionMetadata: ownerMeta(10, 10) });
      mockResidentCount = 0;

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
      expect(mockInvitationsSet).toHaveBeenCalledTimes(1);
    });

    it('DENY: a full house refuses though its counter says it is empty', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      mockGetUser.mockResolvedValue({ subscriptionMetadata: ownerMeta(10, 0) });
      mockResidentCount = 10;

      await expect(
        call(
          createInvitation,
          { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
          { uid: 'owner-uid', token: {} },
        ),
      ).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(mockInvitationsSet).not.toHaveBeenCalled();
    });

    it('ALLOW: succeeds when one resident below the limit', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      withPlan(10, 9);

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
      expect(mockInvitationsSet).toHaveBeenCalledTimes(1);
    });

    it('DENY: pending invitations count toward the limit (bypass check)', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      // 8 accepted + 2 pending == 10, already at the cap of 10.
      withPlan(10, 8);
      mockGetInvitationsForHouse.mockResolvedValue([
        { role: 'guest', expiresAt: future() },
        { role: 'senior-peer', expiresAt: future() },
      ]);

      await expect(
        call(
          createInvitation,
          { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
          { uid: 'owner-uid', token: {} },
        ),
      ).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(mockInvitationsSet).not.toHaveBeenCalled();
    });

    it('ALLOW: expired and already-redeemed invitations do not count as pending', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      withPlan(10, 8);
      mockGetInvitationsForHouse.mockResolvedValue([
        { role: 'guest', expiresAt: new Date(Date.now() - 1000).toISOString() },
        { role: 'guest', redeemedAt: new Date().toISOString(), expiresAt: future() },
        // admin invites never consume a resident slot, regardless of state.
        { role: 'admin', expiresAt: future() },
      ]);

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
    });

    it('ALLOW: maxResidents null (Enterprise/Network) is unlimited, never refused', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      mockGetUser.mockResolvedValue({
        subscriptionMetadata: { tier: 'enterprise', maxResidents: null, houses: {} },
      });

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
      // Unlimited tiers must short-circuit before touching invitation counts.
      expect(mockGetInvitationsForHouse).not.toHaveBeenCalled();
    });

    it('ALLOW: unresolvable limit (no subscriptionMetadata) allows and logs the anomaly', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      mockGetUser.mockResolvedValue(undefined);
      const { logger } = require('firebase-functions');

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'guest' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('unresolvable'),
        expect.objectContaining({ ownerId: 'owner-uid' }),
      );
    });

    it('ALLOW: admin-role invitations skip the resident cap entirely', async () => {
      mockHouseGet.mockResolvedValue({
        exists: true,
        data: () => ({ ownerId: 'owner-uid' }),
      });
      withPlan(10, 10);

      const result = await call(
        createInvitation,
        { email: 'x@x.com', houseId: 'house-1', role: 'admin' },
        { uid: 'owner-uid', token: {} },
      );
      expect(result).toEqual({ token: 'TEST_TOKEN_FIXED' });
      expect(mockGetUser).not.toHaveBeenCalled();
    });
  });

  describe('redeemInvitation', () => {
    const VALID_GUEST = {
      token: 'TEST_TOKEN_FIXED',
      inviterUid: 'inviter-uid',
      houseId: 'house-1',
      role: 'guest' as const,
      invitedEmail: 'alice@x.com',
      expiresAt: future(),
      createdAt: new Date().toISOString(),
    };

    it('DENY: acceptance re-check refuses when the house is already at capacity', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST }),
      });
      mockGetHouse.mockResolvedValue({ ownerId: 'owner-uid' });
      withPlan(10, 10);

      await expect(
        call(
          redeemInvitation,
          { token: 'TEST_TOKEN_FIXED' },
          { uid: 'alice-uid', token: { email: 'alice@x.com' } },
        ),
      ).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
      expect(mockAddHouseRoles).not.toHaveBeenCalled();
    expect(mockAddHouseRoles).not.toHaveBeenCalled();
      expect(mockInvitationsDocUpdate).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    it('ALLOW: accepting under the cap records the new resident occupancy', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST }),
      });
      mockGetHouse.mockResolvedValue({ ownerId: 'owner-uid' });
      withPlan(10, 5);
      mockCreateClaims.mockResolvedValue({ guest: ['house-1'] });

      const result = await call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      );
      expect(result).toEqual({ houseId: 'house-1', role: 'guest' });
      expect(mockUpdateUser).toHaveBeenCalledWith(
        'owner-uid',
        expect.objectContaining({
          subscriptionMetadata: expect.objectContaining({
            houses: expect.objectContaining({ 'house-1': { numberOfGuests: 6 } }),
          }),
        }),
      );
    });

    // Best-effort, as the grant already succeeded; but a failure leaves the cap
    // undercounted, so it is logged with the error and the owner to reconcile.
    it('ALLOW: a failure to record occupancy is logged with its error, and the redeem stands', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST }),
      });
      mockGetHouse.mockResolvedValue({ ownerId: 'owner-uid' });
      withPlan(10, 5);
      mockCreateClaims.mockResolvedValue({ guest: ['house-1'] });
      mockOccupancyFails = true;
      try {
        const result = await call(
          redeemInvitation,
          { token: 'TEST_TOKEN_FIXED' },
          { uid: 'alice-uid', token: { email: 'alice@x.com' } },
        );
        expect(result).toEqual({ houseId: 'house-1', role: 'guest' });
      } finally {
        mockOccupancyFails = false;
      }
      const { logger } = require('firebase-functions');
      expect(logger.error).toHaveBeenCalledWith(
        'redeemInvitation: failed to record resident occupancy',
        expect.objectContaining({
          houseId: 'house-1',
          ownerId: 'owner-uid',
          error: expect.stringContaining('ABORTED'),
        }),
      );
    });

    // The invitation being redeemed is still pending (no redeemedAt) when the
    // cap is re-checked, so it must not take its own slot (SUB-037: the
    // resident who fills the cap could never accept).
    it('ALLOW: the invitation being redeemed does not count against its own slot', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST }),
      });
      mockGetHouse.mockResolvedValue({ ownerId: 'owner-uid' });
      withPlan(10, 9);
      mockGetInvitationsForHouse.mockResolvedValue([{ ...VALID_GUEST }]);
      mockCreateClaims.mockResolvedValue({ guest: ['house-1'] });

      const result = await call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      );
      expect(result).toEqual({ houseId: 'house-1', role: 'guest' });
      expect(mockUpdateUser).toHaveBeenCalledWith(
        'owner-uid',
        expect.objectContaining({
          subscriptionMetadata: expect.objectContaining({
            houses: expect.objectContaining({ 'house-1': { numberOfGuests: 10 } }),
          }),
        }),
      );
    });

    it('DENY: another pending invitation still counts when one is redeemed', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST }),
      });
      mockGetHouse.mockResolvedValue({ ownerId: 'owner-uid' });
      withPlan(10, 9);
      mockGetInvitationsForHouse.mockResolvedValue([
        { ...VALID_GUEST },
        { ...VALID_GUEST, token: 'OTHER_TOKEN', invitedEmail: 'bob@x.com' },
      ]);

      await expect(
        call(
          redeemInvitation,
          { token: 'TEST_TOKEN_FIXED' },
          { uid: 'alice-uid', token: { email: 'alice@x.com' } },
        ),
      ).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(mockAddHouseRoles).not.toHaveBeenCalled();
    });

    it('ALLOW: admin-role redemption skips the resident cap and occupancy recording', async () => {
      mockInvitationsDocGet.mockResolvedValue({
        exists: true,
        data: () => ({ ...VALID_GUEST, role: 'admin' }),
      });
      mockCreateClaims.mockResolvedValue({ admin: ['house-1'] });

      const result = await call(
        redeemInvitation,
        { token: 'TEST_TOKEN_FIXED' },
        { uid: 'alice-uid', token: { email: 'alice@x.com' } },
      );
      expect(result).toEqual({ houseId: 'house-1', role: 'admin' });
      expect(mockGetHouse).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });
  });
});

describe('createInvitation — entitlement gate', () => {
  const houseData = {
    ownerId: 'someone-else',
    adminIds: ['inviter-admin-id'],
    subscriptionStatus: 'active',
  };

  beforeEach(() => {
    mockHouseGet.mockResolvedValue({ exists: true, data: () => houseData });
    mockEnforceHouseEntitlement.mockResolvedValue({
      entitled: true,
      reason: 'active',
    });
  });

  it('consults the entitlement gate with the house and id', async () => {
    await call(
      createInvitation,
      { email: 'a@x.com', houseId: 'house-1', role: 'admin' },
      { uid: 'inviter-uid', token: { admin: { 'house-1': true } } },
    ).catch(() => undefined);

    expect(mockEnforceHouseEntitlement).toHaveBeenCalledWith(
      houseData,
      'house-1',
    );
  });

  it('does not write an invitation when the gate denies the house', async () => {
    mockEnforceHouseEntitlement.mockRejectedValue(
      Object.assign(new Error('no subscription'), {
        code: 'failed-precondition',
      }),
    );
    mockInvitationsSet.mockClear();

    let caught: { code?: string } | undefined;
    try {
      await call(
        createInvitation,
        { email: 'a@x.com', houseId: 'house-1', role: 'admin' },
        { uid: 'inviter-uid', token: { admin: { 'house-1': true } } },
      );
    } catch (err) {
      caught = err as { code?: string };
    }
    expect(caught?.code).toBe('failed-precondition');
    expect(mockInvitationsSet).not.toHaveBeenCalled();
  });
});

// M3 (2026-11-27): the invitation email is the only way an invitee gets the
// link. When it fails the operator must hear so, and the pending invitation,
// which holds a resident slot (util/inviteCapacity), must not stay behind.
describe('createInvitation — the invitation email is not sent', () => {
  const adminCaller = { uid: 'inviter-uid', token: { admin: { 'house-1': true } } };
  const input = { email: 'newadmin@x.com', houseId: 'house-1', role: 'admin' };

  beforeEach(() => {
    // The entitlement describe above leaves a rejecting implementation behind.
    mockEnforceHouseEntitlement.mockReset();
    mockEnforceHouseEntitlement.mockResolvedValue(undefined);
    mockHouseGet.mockResolvedValue({
      exists: true,
      data: () => ({ ownerId: 'someone-else', adminIds: ['inviter-admin-id'] }),
    });
    mockSendOneInviteEmail.mockReset();
    mockSendOneInviteEmail.mockResolvedValueOnce(false);
  });

  it('removes the unsent invitation and refuses with unavailable', async () => {
    // Not "wasn't saved": that is untrue when the removal fails too.
    await expect(call(createInvitation, input, adminCaller)).rejects.toMatchObject({
      code: 'unavailable',
      message: "We couldn't send the invitation email. Please try again.",
    });
    expect(mockInvitationsSet).toHaveBeenCalledTimes(1);
    expect(mockInvitationsDocDelete).toHaveBeenCalledTimes(1);
  });

  it('still refuses with unavailable when removing the invitation fails too', async () => {
    mockInvitationsDocDelete.mockRejectedValueOnce(new Error('deadline-exceeded'));
    await expect(call(createInvitation, input, adminCaller)).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('refuses only once the removal has finished', async () => {
    let finishDelete: () => void = () => undefined;
    mockInvitationsDocDelete.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishDelete = resolve;
      }),
    );
    let settled = false;
    const pending = call(createInvitation, input, adminCaller).catch((e: unknown) => {
      settled = true;
      return e;
    });
    await new Promise((r) => setImmediate(r));
    expect(mockInvitationsDocDelete).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    finishDelete();
    await expect(pending).resolves.toMatchObject({ code: 'unavailable' });
  });

  it('removes the invitation it wrote, not another one', async () => {
    await expect(call(createInvitation, input, adminCaller)).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(mockInvitationsSet.mock.calls[0][0].token).toBe('TEST_TOKEN_FIXED');
    expect(mockInvitationsDocDelete).toHaveBeenCalledWith('TEST_TOKEN_FIXED');
  });

  it('logs the failed removal with its code, never the token', async () => {
    const { logger } = require('firebase-functions');
    mockInvitationsDocDelete.mockRejectedValueOnce(
      Object.assign(new Error('invitations/TEST_TOKEN_FIXED: deadline'), { code: 4 }),
    );
    await expect(call(createInvitation, input, adminCaller)).rejects.toMatchObject({
      code: 'unavailable',
    });
    const logged = JSON.stringify([logger.error.mock.calls, logger.warn.mock.calls, logger.info.mock.calls]);
    expect(logged).not.toContain('TEST_TOKEN_FIXED');
    expect(logger.error).toHaveBeenCalledWith(
      'createInvitation: unsent invitation not removed',
      { houseId: 'house-1', role: 'admin', createdAt: expect.any(String), code: 4 },
    );
  });

  it('keeps the invitation and returns the token when the email went', async () => {
    mockSendOneInviteEmail.mockReset();
    mockSendOneInviteEmail.mockResolvedValueOnce(true);
    await expect(call(createInvitation, input, adminCaller)).resolves.toEqual({
      token: 'TEST_TOKEN_FIXED',
    });
    expect(mockInvitationsDocDelete).not.toHaveBeenCalled();
  });
});
