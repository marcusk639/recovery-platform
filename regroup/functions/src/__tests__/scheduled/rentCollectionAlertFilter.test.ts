/**
 * The rent reconciliation alert (regroup/docs/operations/rent-collection-alerts.md)
 * is a log-based metric whose filter matches ERROR messages by text. A message
 * renamed or added in code silently leaves it (item 6 review, fix 6: the
 * filter still matched "in-flight attempt is stale" after that line was
 * removed). Every ERROR these reconciliation modules log must match a term.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RUNBOOK = join(__dirname, '../../../../docs/operations/rent-collection-alerts.md');
const MODULES = [
  'staleAttempts.ts',
  'rentApplied.ts',
  'chargedEscalation.ts',
  'residentPaymentHolds.ts',
  'residentPaymentRace.ts',
];

/** The `jsonPayload.message:"..."` terms of the metric's --log-filter. */
function filterTerms(): string[] {
  const doc = readFileSync(RUNBOOK, 'utf8');
  const filter = doc.slice(
    doc.indexOf('--log-filter='),
    doc.indexOf('cat > /tmp/rent-recon-policy.json'),
  );
  return [...filter.matchAll(/jsonPayload\.message:"([^"]+)"/g)].map((m) => m[1]);
}

/** The literal messages a module logs at ERROR (both arms of a `? :`). */
function errorMessages(file: string): string[] {
  const src = readFileSync(join(__dirname, '../../scheduled', file), 'utf8');
  const calls = [...src.matchAll(/logger\.error\(\s*([^,]+?),\s*\{/gs)].map((m) => m[1]);
  return calls.flatMap((arg) => [...arg.matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

describe('the rent reconciliation alert filter', () => {
  const terms = filterTerms();

  it('has terms', () => {
    expect(terms.length).toBeGreaterThan(3);
  });

  it.each(MODULES)('matches every ERROR %s logs', (file) => {
    const messages = errorMessages(file);
    expect(messages.length).toBeGreaterThan(0);
    const unmatched = messages.filter((msg) => !terms.some((term) => msg.includes(term)));
    expect(unmatched).toEqual([]);
  });

  it('no longer names messages the code removed', () => {
    expect(terms).not.toContain('in-flight attempt is stale');
    expect(terms).not.toContain('could not flag stale attempt');
  });
});
