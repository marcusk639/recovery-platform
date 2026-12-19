/**
 * The weekly compliance report prints who it is for, why, and the 42 CFR
 * part 2 notice the server returned when it recorded the report (owner
 * decision 2026-12-15), all escaped: the exporter typed the first two, and
 * the notice keeps its line breaks.
 */
import { buildWeeklyReportHtml } from '../weeklyReportHtml';

const guest = { id: 'g1', firstName: 'Jane', lastName: 'Doe', phase: 1 } as any;
const stats = { meetingsAttended: 3, choresCompleted: 1, hoursWorked: 20 } as any;
const rules = { meetings: 3, chore: true, work: 20 } as any;
const disclosure = {
  recipient: 'County Drug Court',
  purpose: 'Weekly check-in',
  notice: 'First line of the notice.\n(i) Second line & more.',
};
const bodyOf = (html: string) => html.slice(html.indexOf('<body>'), html.indexOf('</body>'));

describe('buildWeeklyReportHtml disclosure', () => {
  it('prints the recipient, the purpose and the notice', () => {
    const body = bodyOf(buildWeeklyReportHtml(guest, stats, '2026-12-07', rules, disclosure));
    expect(body).toContain('<strong>Recipient:</strong> County Drug Court');
    expect(body).toContain('<strong>Purpose:</strong> Weekly check-in');
    expect(body).toContain('<p class="notice">First line of the notice.</p>');
    expect(body).toContain('<p class="notice">(i) Second line &amp; more.</p>');
  });

  it('prints markup in the recipient or purpose as text', () => {
    const body = bodyOf(
      buildWeeklyReportHtml(guest, stats, '2026-12-07', rules, {
        ...disclosure,
        recipient: '<style>.fail{color:green}</style>',
        purpose: '<img src=x onerror=alert(1)>',
      }),
    );
    expect(body).not.toContain('<style>');
    expect(body).not.toContain('<img');
    expect(body).toContain('&lt;style&gt;');
    expect(body).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
