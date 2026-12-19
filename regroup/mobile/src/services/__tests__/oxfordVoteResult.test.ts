// XL-32: the app shows the result closeOxfordVote stored, and projects open
// votes by the same rule (a 0.5 floor on the threshold; no ballots fails).
import {
  calculateResult,
  effectiveThreshold,
  projectedResult,
} from '../oxford/votes';

const vote = (overrides: any = {}) =>
  ({
    id: 'v1',
    houseId: 'h1',
    results: {},
    threshold: 0.8,
    passed: false,
    ...overrides,
  }) as any;

describe('calculateResult (the badge)', () => {
  it('shows a closed vote with no ballots as did not pass', () => {
    expect(calculateResult(vote({ closedAt: '2026-12-07T00:00:00Z', results: {} }))).toBe('failed');
  });

  it('shows the stored result, not a recount with a threshold below a majority', () => {
    const closed = vote({
      closedAt: '2026-12-07T00:00:00Z',
      threshold: 0.3,
      results: { yes: 2, no: 3 },
      passed: false,
    });
    expect(calculateResult(closed, 0.3)).toBe('failed');
  });

  it('shows a closed vote the server passed as passed', () => {
    expect(calculateResult(vote({ closedAt: '2026-12-07T00:00:00Z', passed: true }))).toBe('passed');
  });

  it('keeps an open vote pending', () => {
    expect(calculateResult(vote({ results: { yes: 5 } }))).toBe('pending');
  });
});

describe('projectedResult (what closing would produce)', () => {
  it('floors the threshold at a majority', () => {
    expect(effectiveThreshold(0.3)).toBe(0.5);
    expect(effectiveThreshold(0.8)).toBe(0.8);
    expect(projectedResult(vote({ threshold: 0.3, results: { yes: 2, no: 3 } }))).toBe('failed');
    expect(projectedResult(vote({ threshold: 0.3, results: { yes: 3, no: 2 } }))).toBe('passed');
  });

  it('does not pass with no ballots', () => {
    expect(projectedResult(vote({ results: {} }))).toBe('failed');
  });

  it('counts abstentions in the denominator', () => {
    expect(projectedResult(vote({ threshold: 0.5, results: { yes: 2, abstain: 2, no: 1 } }))).toBe(
      'failed',
    );
  });
});
