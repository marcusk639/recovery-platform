// src/__tests__/util/pushTarget.test.ts
import { notificationTarget, pushData } from '../../util/pushTarget';

describe('pushData', () => {
  it('carries the screen and the house as strings', () => {
    expect(pushData({ screen: 'paymentDashboard', houseId: 'h1' })).toEqual({
      screen: 'paymentDashboard',
      houseId: 'h1',
    });
  });

  it('leaves out a missing house', () => {
    expect(pushData({ screen: 'residentPayment' })).toEqual({ screen: 'residentPayment' });
  });
});

describe('notificationTarget', () => {
  it('opens the disputes for a staff dispute notice, never for the resident', () => {
    expect(notificationTarget({ type: 'dispute', houseId: 'h1', adminNotification: true })).toEqual({
      screen: 'houseDisputes',
      houseId: 'h1',
    });
    expect(notificationTarget({ type: 'dispute', houseId: 'h1', adminNotification: false })).toBeUndefined();
  });

  it('opens the application list for a new application', () => {
    expect(notificationTarget({ type: 'application-received', houseId: 'h1' })).toEqual({
      screen: 'applicationList',
      houseId: 'h1',
    });
  });

  it('has no target for other types, and drops a non-string house', () => {
    expect(notificationTarget({ type: 'invite', houseId: 'h1' })).toBeUndefined();
    expect(notificationTarget({ type: 'application-received', houseId: 7 })).toEqual({
      screen: 'applicationList',
      houseId: undefined,
    });
  });
});
