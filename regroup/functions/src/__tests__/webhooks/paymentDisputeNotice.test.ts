// What stage a rent dispute is at, and what the house's money staff are told.
// The house cannot see or answer a dispute (destination charges put it on the
// platform), so no notice asks it to respond. Pushes reach a lock screen:
// amounts only, never a resident's name.
import { disputeStage, houseNoticeFor, noticeDue } from '../../webhooks/paymentDisputeNotice';

describe('disputeStage', () => {
  it.each([
    ['created', 'warning_needs_response', 'card', 'inquiry'],
    ['created', 'warning_needs_response', 'us_bank_account', 'inquiry'],
    ['created', 'needs_response', 'card', 'chargeback'],
    ['created', 'needs_response', null, 'chargeback'],
    ['created', 'needs_response', 'us_bank_account', 'achFinal'],
    ['created', 'lost', 'us_bank_account', 'achFinal'],
    ['funds_withdrawn', 'needs_response', 'card', 'chargeback'],
    ['funds_withdrawn', 'lost', 'us_bank_account', 'achFinal'],
    // A late created or funds_withdrawn event reads the dispute as it is now,
    // so its notice says where the dispute stands, not where it started.
    ['created', 'lost', 'card', 'lost'],
    ['funds_withdrawn', 'lost', 'card', 'lost'],
    ['created', 'won', 'card', 'won'],
    ['funds_withdrawn', 'won', 'us_bank_account', 'won'],
    ['closed', 'won', 'card', 'won'],
    ['closed', 'lost', 'card', 'lost'],
    ['closed', 'lost', 'us_bank_account', 'lost'],
  ] as const)('%s with status %s on %s is %s', (event, status, method, stage) => {
    expect(disputeStage(event, status, method)).toBe(stage);
  });

  it.each([
    ['closed', 'warning_closed'],
    ['created', 'prevented'],
    ['funds_withdrawn', 'warning_needs_response'],
  ] as const)('%s with status %s needs no notice', (event, status) => {
    expect(disputeStage(event, status, 'card')).toBeNull();
  });
});

describe('noticeDue', () => {
  it('sends each stage once', () => {
    expect(noticeDue('chargeback', [])).toBe(true);
    expect(noticeDue('chargeback', ['chargeback'])).toBe(false);
    expect(noticeDue('chargeback', ['inquiry'])).toBe(true); // an inquiry that escalated
  });

  it("does not follow a final bank reversal with a 'lost' notice", () => {
    expect(noticeDue('lost', ['achFinal'])).toBe(false);
  });

  it('sends nothing for no stage', () => {
    expect(noticeDue(null, [])).toBe(false);
  });
});

describe('houseNoticeFor', () => {
  const all = ['inquiry', 'chargeback', 'achFinal', 'won', 'lost'] as const;

  it.each(all)('%s: names the amount and never asks the house to respond', (stage) => {
    const { title, body } = houseNoticeFor(stage, { amountCents: 80000, takenCents: 79400 });
    expect(title.length).toBeGreaterThan(0);
    expect(body).toContain('$800.00');
    expect(body).not.toMatch(/respond|reply|submit|evidence/i);
  });

  it('says what was taken back when a reversal was made', () => {
    expect(houseNoticeFor('chargeback', { amountCents: 80000, takenCents: 79400 }).body).toContain(
      '$794.00',
    );
    expect(houseNoticeFor('achFinal', { amountCents: 80000, takenCents: 79400 }).body).toContain(
      '$794.00',
    );
  });

  it("doesn't claim money moved when nothing was taken back", () => {
    const body = houseNoticeFor('chargeback', { amountCents: 80000, takenCents: 0 }).body;
    expect(body).not.toMatch(/taken back/);
  });

  it('tells the house that no money moved on an inquiry', () => {
    expect(houseNoticeFor('inquiry', { amountCents: 80000, takenCents: 0 }).body).toMatch(
      /no money has moved/i,
    );
  });

  it("tells the house what went back on the resident's balance when it is lost for good", () => {
    for (const stage of ['achFinal', 'lost'] as const) {
      const body = houseNoticeFor(stage, {
        amountCents: 80000,
        takenCents: 79400,
        restoredCents: 60000,
      }).body;
      expect(body).toMatch(/\$600\.00 is back on the resident's balance/);
    }
  });

  it("claims nothing about the resident's balance when nothing went back on it", () => {
    for (const stage of ['achFinal', 'lost'] as const) {
      const body = houseNoticeFor(stage, { amountCents: 80000, takenCents: 79400 }).body;
      expect(body).not.toMatch(/resident's balance/);
    }
  });

  it("says the rent came off the resident's balance again on a win after an ACH reversal", () => {
    const body = houseNoticeFor('won', {
      amountCents: 80000,
      takenCents: 79400,
      undoneCents: 80000,
    }).body;
    expect(body).toMatch(/\$800\.00 put back on the resident's balance has come off again/);
    expect(houseNoticeFor('won', { amountCents: 80000, takenCents: 79400 }).body).not.toMatch(
      /resident's balance/,
    );
  });

  it('tells the house the platform paid the dispute fees on a loss', () => {
    expect(houseNoticeFor('lost', { amountCents: 80000, takenCents: 79400 }).body).toMatch(
      /Regroup paid the bank's dispute fees/,
    );
  });

  it('says the share came back only when it really did', () => {
    // A won dispute whose original transfer had no destination is never paid
    // back (transferReversals logs it); the push must not claim it was.
    const none = houseNoticeFor('won', { amountCents: 80000, takenCents: 79400, returnedCents: 0 });
    expect(none.body).not.toMatch(/returned/);
    const paid = houseNoticeFor('won', {
      amountCents: 80000,
      takenCents: 79400,
      returnedCents: 79400,
    });
    expect(paid.body).toMatch(/\$794\.00 taken back from your balance has been returned/);
  });
});
