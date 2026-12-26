import {
  OUTCOME_OPTIONS,
  VOTE_FIELDS,
  buildMinutesPayload,
  hasTreasuryEntry,
  minutesDateLabel,
  newAgendaItem,
  newDecision,
  outcomeLabel,
  parseVote,
  voteLabel,
  type MinutesFormValues,
} from '../editMeetingMinutesRules';

const blank = (over: Partial<MinutesFormValues> = {}): MinutesFormValues => ({
  chair: '',
  secretary: '',
  attendanceCount: '0',
  memberQuorum: false,
  openedAt: '',
  closedAt: '',
  openingPrayer: true,
  closingPrayer: true,
  openingBalance: '',
  collection7th: '',
  expenses: '',
  closingBalance: '',
  prudentReserve: '',
  treasuryNotes: '',
  agendaItems: [],
  decisions: [],
  nextMeetingLocation: '',
  announcements: '',
  ...over,
});

describe('labels', () => {
  it('lists the outcomes in pill order with spaced labels', () => {
    expect(OUTCOME_OPTIONS).toEqual([
      'no_action',
      'voted',
      'tabled',
      'information_only',
    ]);
    expect(OUTCOME_OPTIONS.map(outcomeLabel)).toEqual([
      'no action',
      'voted',
      'tabled',
      'information only',
    ]);
  });

  it('labels the vote fields For, Against, Abstain', () => {
    expect(VOTE_FIELDS.map(voteLabel)).toEqual(['For', 'Against', 'Abstain']);
  });

  it('formats the meeting date as MMM d, yyyy', () => {
    // Local noon, so the date is the same in every zone the suite runs in.
    expect(minutesDateLabel(new Date(2026, 10, 2, 12).getTime())).toBe(
      'Nov 2, 2026',
    );
  });
});

describe('parseVote', () => {
  it.each([
    ['7', 7],
    ['', 0],
    ['abc', 0],
    ['4x', 4],
    ['2.9', 2],
    ['-3', -3],
  ])('parses %p as %p', (v, n) => {
    expect(parseVote(v)).toBe(n);
  });
});

describe('new entries', () => {
  it('builds a blank agenda item with a time-based id', () => {
    expect(newAgendaItem(42)).toEqual({
      itemId: 'item_42',
      title: '',
      notes: '',
      outcome: 'no_action',
    });
  });

  it('builds a blank decision that passes', () => {
    expect(newDecision()).toEqual({
      topic: '',
      motionText: '',
      movedBy: '',
      secondedBy: '',
      voteFor: 0,
      voteAgainst: 0,
      voteAbstain: 0,
      passed: true,
    });
    expect(newDecision()).not.toBe(newDecision());
  });
});

describe('hasTreasuryEntry', () => {
  it('is truthy only when a balance field has text', () => {
    expect(hasTreasuryEntry(blank())).toBeFalsy();
    expect(hasTreasuryEntry(blank({prudentReserve: '5'}))).toBeFalsy();
    expect(hasTreasuryEntry(blank({treasuryNotes: 'x'}))).toBeFalsy();
    expect(hasTreasuryEntry(blank({openingBalance: '0'}))).toBeTruthy();
    expect(hasTreasuryEntry(blank({collection7th: '1'}))).toBeTruthy();
    expect(hasTreasuryEntry(blank({expenses: '1'}))).toBeTruthy();
    expect(hasTreasuryEntry(blank({closingBalance: '1'}))).toBeTruthy();
  });
});

describe('buildMinutesPayload', () => {
  it('drops blank optional text and the treasury report', () => {
    expect(buildMinutesPayload(blank())).toEqual({
      chair: '',
      secretary: '',
      attendanceCount: 0,
      memberQuorum: false,
      openedAt: undefined,
      closedAt: undefined,
      openingPrayer: true,
      closingPrayer: true,
      treasuryReport: undefined,
      agendaItems: [],
      decisions: [],
      nextMeetingLocation: undefined,
      announcements: undefined,
    });
  });

  it('parses counts and amounts', () => {
    const items = [
      {itemId: 'a', title: 't', notes: '', outcome: 'voted' as const},
    ];
    const payload = buildMinutesPayload(
      blank({
        attendanceCount: '12abc',
        openedAt: '7:00 PM',
        openingBalance: '10.5',
        collection7th: 'x',
        closingBalance: '-1',
        prudentReserve: '3',
        treasuryNotes: 'n',
        agendaItems: items,
        announcements: 'a',
      }),
    );
    expect(payload.attendanceCount).toBe(12);
    expect(payload.openedAt).toBe('7:00 PM');
    expect(payload.treasuryReport).toEqual({
      openingBalance: 10.5,
      collection7thTradition: 0,
      expenses: 0,
      closingBalance: -1,
      prudentReserve: 3,
      notes: 'n',
    });
    expect(payload.agendaItems).toBe(items);
    expect(payload.announcements).toBe('a');
  });

  it('omits empty treasury notes', () => {
    expect(
      buildMinutesPayload(blank({expenses: '2'})).treasuryReport?.notes,
    ).toBeUndefined();
  });
});
