// src/__tests__/callable/complianceAudit.emulator.test.ts
//
// On the functions emulator admin.firestore.FieldValue is undefined (#282), so
// a record written through it threw before anything was saved, and every
// weekly report and court export was refused there. The writer takes
// FieldValue from firebase-admin/firestore instead.

jest.mock('firebase-admin', () => {
  const { memDb } = require('../helpers/memFirestore');
  // Like the functions emulator: the namespace's firestore has no FieldValue.
  return { firestore: () => memDb };
});
jest.mock('firebase-admin/firestore', () => {
  const { fieldValue } = require('../helpers/memFirestore');
  return { FieldValue: fieldValue };
});

import { mem } from '../helpers/memFirestore';
import {
  COMPLIANCE_DISCLOSURES,
  COMPLIANCE_EXPORTS,
  recordComplianceExport,
} from '../../callable/complianceAudit';

beforeEach(() => mem.reset());

describe('recordComplianceExport without admin.firestore.FieldValue (functions emulator)', () => {
  it('records a weekly report export and its disclosure', async () => {
    const exportId = await recordComplianceExport(
      {
        kind: 'weeklyReport',
        houseId: 'house-1',
        residentId: 'guest-a',
        guestIds: ['guest-a'],
        callerUid: 'op-1',
        callerRole: 'owner',
        recipient: 'Probation office',
        purpose: 'Weekly check-in',
        format: 'pdf',
        startDate: '2026-12-14',
        endDate: '2026-12-20',
        categories: ['meetings'],
      },
      [{ guestId: 'guest-a', categories: ['meetings'] }],
    );

    expect(mem.get(`${COMPLIANCE_EXPORTS}/${exportId}`)).toMatchObject({
      houseId: 'house-1',
      kind: 'weeklyReport',
    });
    expect(mem.get(`${COMPLIANCE_DISCLOSURES}/${exportId}_guest-a`)).toMatchObject({
      exportId,
      guestId: 'guest-a',
    });
  });
});
