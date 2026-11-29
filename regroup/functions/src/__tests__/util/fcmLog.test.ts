// src/__tests__/util/fcmLog.test.ts
import { deviceMarker, sendFailure } from '../../util/fcmLog';

describe('deviceMarker', () => {
  it('is 8 hex digits, the same for one token and different for another', () => {
    const marker = deviceMarker('fcm-token-abc');
    expect(marker).toMatch(/^[0-9a-f]{8}$/);
    expect(deviceMarker('fcm-token-abc')).toBe(marker);
    expect(deviceMarker('fcm-token-xyz')).not.toBe(marker);
  });

  it('does not contain the token', () => {
    expect(deviceMarker('abcdef12')).not.toContain('abcdef12');
  });

  // A stored token list can hold a non-string; the log line must not throw.
  it("says 'none' for a missing or non-string token instead of throwing", () => {
    expect(deviceMarker(undefined)).toBe('none');
    expect(deviceMarker(null)).toBe('none');
    expect(deviceMarker('')).toBe('none');
    expect(sendFailure(42, { code: 'messaging/invalid-argument' })).toEqual({
      code: 'messaging/invalid-argument',
      device: 'none',
    });
  });
});

describe('sendFailure', () => {
  it("carries the error's code and the device marker, nothing else", () => {
    const fields = sendFailure('secret-token', {
      code: 'messaging/invalid-registration-token',
      message: 'bad secret-token',
    });
    expect(fields).toEqual({
      code: 'messaging/invalid-registration-token',
      device: deviceMarker('secret-token'),
    });
    expect(JSON.stringify(fields)).not.toContain('secret-token');
  });

  it("says 'unknown' for an error with no code", () => {
    expect(sendFailure('t', new Error('boom')).code).toBe('unknown');
    expect(sendFailure('t', undefined).code).toBe('unknown');
  });
});
