// Which disputes Regroup answers with evidence, and when an answered one
// needs answering again.
import { evidenceStateFor } from '../../disputes/evidenceState';

describe('evidenceStateFor: a new record', () => {
  it.each([
    ['needs_response', 'card', true, 'pending'],
    ['warning_needs_response', 'card', true, 'pending'],
    // An ACH inquiry (proof of authorization) can be answered; an ACH dispute is final.
    ['warning_needs_response', 'us_bank_account', true, 'pending'],
    ['needs_response', 'us_bank_account', true, 'notContestable'],
    ['lost', 'us_bank_account', true, 'notContestable'],
    // Already answered elsewhere, or decided: nothing to submit.
    ['under_review', 'card', true, 'closed'],
    ['won', 'card', true, 'closed'],
    ['lost', 'card', true, 'closed'],
    ['prevented', 'card', true, 'closed'],
    // An operator's subscription invoice: the platform answers it in the Dashboard.
    ['needs_response', 'card', false, 'manual'],
  ] as const)('%s on %s (rent: %s) is %s', (status, method, isRent, state) => {
    expect(evidenceStateFor(undefined, undefined, status, method, isRent)).toBe(state);
  });
});

describe('evidenceStateFor: an existing record', () => {
  it('keeps the stored state', () => {
    expect(evidenceStateFor('submitted', 'needs_response', 'under_review', 'card', true)).toBe(
      'submitted',
    );
    expect(evidenceStateFor('pending', 'needs_response', 'needs_response', 'card', true)).toBe(
      'pending',
    );
  });

  it('reopens an answered inquiry that escalates to a chargeback (it needs a new response)', () => {
    expect(
      evidenceStateFor('submitted', 'warning_under_review', 'needs_response', 'card', true),
    ).toBe('pending');
    expect(
      evidenceStateFor('closed', 'warning_needs_response', 'needs_response', 'card', true),
    ).toBe('pending');
  });

  it('does not reopen a chargeback already answered', () => {
    expect(evidenceStateFor('submitted', 'under_review', 'needs_response', 'card', true)).toBe(
      'submitted',
    );
  });

  it.each(['manual', 'notContestable'] as const)(
    "never reopens a %s dispute on escalation (it is not Regroup's to answer)",
    (stored) => {
      // notContestable exists only for rent (an ACH reversal); manual only for not rent.
      const isRent = stored === 'notContestable';
      expect(
        evidenceStateFor(stored, 'warning_needs_response', 'needs_response', 'card', isRent),
      ).toBe(stored);
    },
  );

  it.each(['submitted', 'closed', 'pending'] as const)(
    'a dispute not on rent is manual whatever it held (%s), even on escalation',
    (stored) => {
      expect(
        evidenceStateFor(stored, 'warning_needs_response', 'needs_response', 'card', false),
      ).toBe('manual');
    },
  );

  it('an answered ACH inquiry that escalates is final, not reopened', () => {
    expect(
      evidenceStateFor(
        'submitted',
        'warning_under_review',
        'needs_response',
        'us_bank_account',
        true,
      ),
    ).toBe('notContestable');
  });
});
