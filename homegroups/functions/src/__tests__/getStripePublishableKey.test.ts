/**
 * getStripePublishableKey hands clients the publishable key that matches the
 * server's secret key, so an app build can never pair a test key with live
 * PaymentIntents (or keys from two different accounts).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockOnCall(...args: any[]) {
  if (typeof args[0] === 'function') return args[0];
  if (typeof args[1] === 'function') return args[1];
  return args[0];
}

jest.mock('firebase-functions/v2/https', () => ({
  onCall: mockOnCall,
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = 'HttpsError';
    }
  },
}));

jest.mock('firebase-functions/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const mockGetPublishableKey = jest.fn();
jest.mock('../utils/stripe', () => ({
  getPublishableKey: () => mockGetPublishableKey(),
}));

import { getStripePublishableKey } from '../callable/getStripePublishableKey';
import * as logger from 'firebase-functions/logger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = getStripePublishableKey as unknown as (req: any) => Promise<any>;

beforeEach(() => jest.clearAllMocks());

it("returns the server's publishable key, signed in or not", async () => {
  mockGetPublishableKey.mockReturnValue('pk_live_p');
  await expect(call({ data: {} })).resolves.toEqual({
    publishableKey: 'pk_live_p',
  });
  await expect(call({ auth: { uid: 'u1' }, data: {} })).resolves.toEqual({
    publishableKey: 'pk_live_p',
  });
});

it('fails with failed-precondition and logs when the keys are misconfigured', async () => {
  const misconfigured = new Error('publishable key is test mode');
  mockGetPublishableKey.mockImplementation(() => {
    throw misconfigured;
  });
  await expect(call({ data: {} })).rejects.toMatchObject({
    code: 'failed-precondition',
    message: 'Payments are not configured.',
  });
  expect(logger.error).toHaveBeenCalledWith(
    'Stripe publishable key is misconfigured:',
    misconfigured,
  );
});
