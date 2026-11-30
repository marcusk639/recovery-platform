// deliverToHouseAdmins: the house money-staff push with its outcome made
// visible, for callers that must not record a notice as told when nothing
// went out (rent disputes). sendFcmToHouseAdmins keeps its fire-and-forget
// contract on top of it (notifications.test.ts).
//
// The failure shape is FCM's own: messaging.send rejects per token with a
// FirebaseMessagingError carrying a `messaging/...` code.
const mockMessagingSend = jest.fn();
const mockMessaging = jest.fn(() => ({ send: mockMessagingSend }));

const docGetMocks: Record<string, jest.Mock> = {};
const getDocGetMock = (collection: string, id: string): jest.Mock =>
  (docGetMocks[`${collection}/${id}`] ??= jest.fn());
let roleRecords: { id: string; data: Record<string, unknown> }[] = [];
const mockFirestoreCollection = jest.fn((collection: string) => ({
  doc: jest.fn((id: string) => ({ get: getDocGetMock(collection, id) })),
  where: jest.fn((field: string, _op: string, value: unknown) => ({
    get: jest.fn(async () => ({
      docs: roleRecords
        .filter((r) => collection === 'house-roles' && r.data[field] === value)
        .map((r) => ({ id: r.id, data: () => r.data })),
    })),
  })),
}));
const mockFirestore = jest.fn(() => ({ collection: mockFirestoreCollection }));

jest.mock('firebase-admin', () => ({
  messaging: mockMessaging,
  firestore: mockFirestore,
  default: { messaging: mockMessaging, firestore: mockFirestore },
  __esModule: true,
}));
jest.mock('../../api/firestore', () => ({
  getUser: jest.fn(),
  addNotification: jest.fn(),
  userCollection: { doc: jest.fn() },
  app: {},
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import { logger } from 'firebase-functions';
import { deliverToHouseAdmins, sendFcmToHouseAdmins } from '../../util/notifications';

const house = {
  exists: true,
  data: () => ({ superAdminId: 'owner-uid', ownerId: 'owner-uid' }),
};
const withTokens = (...tokens: string[]) => ({
  exists: true,
  data: () => ({ messagingToken: tokens }),
});
const fcmError = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(docGetMocks).forEach((k) => delete docGetMocks[k]);
  roleRecords = [];
  getDocGetMock('houses', 'house-1').mockResolvedValue(house);
});

const seedStaff = () => {
  roleRecords.push({ id: 'house-1_manager-uid', data: { houseId: 'house-1', tier: 'manager' } });
  getDocGetMock('users', 'owner-uid').mockResolvedValue(withTokens('t-owner'));
  getDocGetMock('users', 'manager-uid').mockResolvedValue(withTokens('t-manager'));
};

describe('deliverToHouseAdmins', () => {
  it('reports how many sends went out', async () => {
    seedStaff();
    mockMessagingSend.mockResolvedValue('projects/x/messages/1');

    await expect(deliverToHouseAdmins('house-1', 'T', 'B', 'paymentDashboard')).resolves.toEqual({
      outcome: 'sent',
      sent: 2,
    });
  });

  it('counts a delivery when at least one token took it', async () => {
    seedStaff();
    mockMessagingSend
      .mockResolvedValueOnce('projects/x/messages/1')
      .mockRejectedValueOnce(fcmError('messaging/internal-error'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'sent',
      sent: 1,
    });
  });

  it('reports a failure when every token failed for a reason that may pass', async () => {
    seedStaff();
    mockMessagingSend
      .mockRejectedValueOnce(fcmError('messaging/internal-error'))
      .mockRejectedValueOnce(fcmError('messaging/server-unavailable'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'failed',
      failed: 2,
    });
  });

  it('reports no reachable recipient when every token is dead for good', async () => {
    // Retrying would never succeed: the device unregistered, or the token is
    // malformed (firebase-admin 13 reports that as invalid-argument).
    seedStaff();
    mockMessagingSend
      .mockRejectedValueOnce(fcmError('messaging/registration-token-not-registered'))
      .mockRejectedValueOnce(fcmError('messaging/invalid-argument'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'noRecipients',
    });
  });

  it('a mismatched-credential token beside an unregistered one is dead', async () => {
    seedStaff();
    mockMessagingSend
      .mockRejectedValueOnce(fcmError('messaging/mismatched-credential'))
      .mockRejectedValueOnce(fcmError('messaging/registration-token-not-registered'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'noRecipients',
    });
  });

  it('every token failing mismatched-credential is a project-level problem: failed, logged at error', async () => {
    // firebase-admin maps a project-wide PERMISSION_DENIED (IAM or the FCM
    // API off) to mismatched-credential; marking that "nobody reachable"
    // would silently drop every notice during the outage.
    seedStaff();
    mockMessagingSend.mockRejectedValue(fcmError('messaging/mismatched-credential'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'failed',
      failed: 2,
    });
    expect(logger.error).toHaveBeenCalledWith(
      'sendFcmToHouseAdmins: push credentials rejected for every token',
      { houseId: 'house-1', code: 'messaging/mismatched-credential' },
    );
  });

  it('drops a non-string or empty token before sending, instead of failing the whole push', async () => {
    // firebase-admin throws on a non-string token before any send, which
    // would make the event retry for days.
    getDocGetMock('users', 'owner-uid').mockResolvedValue({
      exists: true,
      data: () => ({ messagingToken: ['t-owner', 42, '', null, { x: 1 }] }),
    });
    mockMessagingSend.mockResolvedValue('projects/x/messages/1');

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'sent',
      sent: 1,
    });
    expect(mockMessagingSend.mock.calls.map((c) => c[0].token)).toEqual(['t-owner']);
    expect(logger.warn).toHaveBeenCalledWith('sendFcmToHouseAdmins: unusable tokens dropped', {
      houseId: 'house-1',
      dropped: 4,
    });
  });

  it('an Apple push setup problem is retryable and logged at error with its code', async () => {
    seedStaff();
    mockMessagingSend.mockRejectedValue(fcmError('messaging/third-party-auth-error'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'failed',
      failed: 2,
    });
    expect(logger.error).toHaveBeenCalledTimes(1); // once per push, not per token
    expect(logger.error).toHaveBeenCalledWith(
      'sendFcmToHouseAdmins: push auth problem (APNs or FCM credentials)',
      { houseId: 'house-1', code: 'messaging/third-party-auth-error' },
    );
  });

  it('a transient failure beside a dead token is still a failure (worth a retry)', async () => {
    seedStaff();
    mockMessagingSend
      .mockRejectedValueOnce(fcmError('messaging/registration-token-not-registered'))
      .mockRejectedValueOnce(fcmError('messaging/internal-error'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'failed',
      failed: 1,
    });
  });

  it('reports no recipients for a house with no staff tokens, or no house', async () => {
    getDocGetMock('users', 'owner-uid').mockResolvedValue({ exists: true, data: () => ({}) });
    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).resolves.toEqual({
      outcome: 'noRecipients',
    });

    getDocGetMock('houses', 'house-2').mockResolvedValue({ exists: false, data: () => undefined });
    await expect(deliverToHouseAdmins('house-2', 'T', 'B')).resolves.toEqual({
      outcome: 'noRecipients',
    });
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  it('throws when the recipients cannot be read, so the caller can retry', async () => {
    getDocGetMock('houses', 'house-1').mockRejectedValue(new Error('unavailable'));

    await expect(deliverToHouseAdmins('house-1', 'T', 'B')).rejects.toThrow('unavailable');
  });
});

describe('sendFcmToHouseAdmins keeps its contract', () => {
  it('never throws, even when the recipients cannot be read', async () => {
    getDocGetMock('houses', 'house-1').mockRejectedValue(new Error('unavailable'));

    await expect(sendFcmToHouseAdmins('house-1', 'T', 'B')).resolves.toBeUndefined();
  });
});
