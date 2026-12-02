// What leaves for the card issuer when Regroup answers a rent dispute
// (owner decision 2026-11-29): the neutral rent ledger only. Never recovery or
// health data, check-ins, chores, drug tests or intake, and nothing that says
// the house is a sober living home. The lease and any other document reach the
// issuer only when house money staff attach them to that dispute.
//
// The mapper is handed raw Firestore documents, as the loader reads them, so
// this proves it picks fields by allowlist rather than trusting its input.
import { buildDisputeEvidence } from '../../disputes/evidenceMapper';

// A resident record carrying everything sensitive the app stores about one.
const guest = {
  firstName: 'Jordan',
  lastName: 'Rivera',
  email: 'jordan@example.com',
  moveInDate: '2026-03-01',
  phoneNumber: '+15555550123',
  dateOfBirth: '1990-01-01',
  phase: 'Phase 2',
  sobrietyDate: '2025-12-24',
  drugTests: [{ result: 'negative', date: '2026-10-01' }],
  intake: { substance: 'alcohol', referral: 'county treatment court' },
  currentChore: 'kitchen',
  meetingsAttended: 42,
  notes: 'relapse prevention plan',
  emergencyContact: 'Sam Rivera',
  probationOfficer: 'Officer Lee',
};

const evidence = () =>
  buildDisputeEvidence({
    disputedAmountCents: 80000,
    disputedPaymentAt: new Date('2026-11-01T15:00:00Z'),
    guest,
    priorPayments: [
      { at: new Date('2026-10-01T15:00:00Z'), amountCents: 80000 },
      { at: new Date('2026-09-01T15:00:00Z'), amountCents: 80000 },
    ],
    refundedCents: 0,
    staffFiles: [],
  });

const BANNED = [
  'sober',
  'sobriety',
  'recovery',
  'treatment',
  'rehab',
  'detox',
  'addict',
  'substance',
  'alcohol',
  'drug',
  'relapse',
  'intake',
  'chore',
  'meeting',
  'check-in',
  'phase',
  'probation',
  'court',
  '12-step',
  'twelve step',
];

describe('dispute evidence never carries recovery or health data', () => {
  it.each(BANNED)('contains no "%s"', (word) => {
    expect(JSON.stringify(evidence()).toLowerCase()).not.toContain(word);
  });

  it('uses only the allowlisted resident fields', () => {
    const text = JSON.stringify(evidence());
    for (const value of [
      guest.phoneNumber,
      guest.dateOfBirth,
      guest.sobrietyDate,
      guest.currentChore,
      guest.notes,
      guest.emergencyContact,
      guest.probationOfficer,
      'negative',
      'county',
      '42',
    ]) {
      expect(text).not.toContain(value);
    }
  });

  it('never names the house (a house name can say what kind of home it is)', () => {
    // The mapper isn't even given the house; this pins that its fixed text
    // describes the service neutrally.
    expect(evidence().product_description).toMatch(/residential housing/i);
  });

  it('attaches no file unless staff attached it to this dispute', () => {
    const e = evidence();
    expect(e.service_documentation).toBeUndefined();
    expect(e.customer_communication).toBeUndefined();
    expect(e.uncategorized_file).toBeUndefined();
    expect(e.receipt).toBeUndefined();
  });
});
