/**
 * The server finds a house's primary owner and staff by querying house-roles on
 * houseId (functions/src/util/houseRoleStore.ts primaryOwnerUid, staffUids). A
 * seeded record without it leaves every seeded house with "no owner record", so
 * guest and peer-leader invitations there are refused.
 */
const fs = require('fs');
const path = require('path');
const { roleRecord } = require('../houseRoles');

describe('roleRecord', () => {
  it('carries the house id, so the primary-owner and staff queries find it', () => {
    const r = roleRecord('test-house-123', {
      tier: 'owner',
      primary: true,
      grantedBy: 'seed',
      grantedAt: 'T',
    });
    expect(r).toEqual({
      houseId: 'test-house-123',
      tier: 'owner',
      primary: true,
      grantedBy: 'seed',
      grantedAt: 'T',
      via: 'seed',
    });
  });

  it('marks staff records as not primary', () => {
    const r = roleRecord('test-house-123', {
      tier: 'manager',
      grantedBy: 'e2e-manager',
      grantedAt: 'T',
    });
    expect(r).toMatchObject({ houseId: 'test-house-123', tier: 'manager', primary: false });
  });

  it('refuses a record with no house id', () => {
    expect(() => roleRecord('', { tier: 'owner', grantedBy: 'seed', grantedAt: 'T' })).toThrow(
      /houseId/,
    );
  });

  it('is how the seed writes every house-roles document', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
    const writes = src.split('\n').filter((line) => line.includes('house-roles/'));
    expect(writes.length).toBeGreaterThan(0);
    for (const line of writes) expect(line).toMatch(/\.set\(roleRecord\(/);
  });
});
